import { normalizeImportedUrl, createBookmark, createFolder, replaceBookmarkTags } from './library-service.js';
import { parseTagText } from '../lib/validation.js';
import { parseCsv } from '../lib/csv.js';

function downloadBlob(blob, fileName) {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

function buildTagMap(library) {
  const tagsById = new Map(library.tags.map((tag) => [tag.id, tag.name]));
  const tagsByBookmark = new Map();

  for (const link of library.bookmarkTags) {
    const tagName = tagsById.get(link.tag_id);
    if (!tagName) continue;
    if (!tagsByBookmark.has(link.bookmark_id)) tagsByBookmark.set(link.bookmark_id, []);
    tagsByBookmark.get(link.bookmark_id).push(tagName);
  }

  return tagsByBookmark;
}

export function exportJsonBackup(library) {
  const tagsByBookmark = buildTagMap(library);
  const payload = {
    format: 'linkgarden-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    folders: library.folders.map((folder) => ({
      id: folder.id,
      name: folder.name,
      parentId: folder.parent_id,
      deletedAt: folder.deleted_at,
    })),
    bookmarks: library.bookmarks.map((bookmark) => ({
      id: bookmark.id,
      title: bookmark.title,
      url: bookmark.url,
      description: bookmark.description,
      notes: bookmark.notes,
      folderId: bookmark.folder_id,
      isFavorite: bookmark.is_favorite,
      createdAt: bookmark.created_at,
      deletedAt: bookmark.deleted_at,
      tags: tagsByBookmark.get(bookmark.id) ?? [],
    })),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `linkgarden-${new Date().toISOString().slice(0, 10)}.json`);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

export function exportBookmarkHtml(library) {
  const folders = library.folders.filter((folder) => !folder.deleted_at);
  const bookmarks = library.bookmarks.filter((bookmark) => !bookmark.deleted_at);
  const tagsByBookmark = buildTagMap(library);

  function renderLevel(parentId, depth = 0) {
    if (depth > 20) return '';

    const folderMarkup = folders
      .filter((folder) => folder.parent_id === parentId)
      .map((folder) => {
        const children = renderLevel(folder.id, depth + 1);
        const links = bookmarks
          .filter((bookmark) => bookmark.folder_id === folder.id)
          .map((bookmark) => renderBookmark(bookmark))
          .join('\n');

        return `<DT><H3>${escapeHtml(folder.name)}</H3>\n<DL><p>\n${links}\n${children}\n</DL><p>`;
      });

    const rootLinks = bookmarks
      .filter((bookmark) => bookmark.folder_id === parentId)
      .map((bookmark) => renderBookmark(bookmark));

    return [...rootLinks, ...folderMarkup].join('\n');
  }

  function renderBookmark(bookmark) {
    const tags = (tagsByBookmark.get(bookmark.id) ?? []).join(',');
    const added = Math.floor(new Date(bookmark.created_at).getTime() / 1000) || 0;
    return `<DT><A HREF="${escapeHtml(bookmark.url)}" ADD_DATE="${added}" TAGS="${escapeHtml(tags)}">${escapeHtml(bookmark.title)}</A>`;
  }

  const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>LinkGarden Bookmarks</TITLE>\n<H1>LinkGarden Bookmarks</H1>\n<DL><p>\n${renderLevel(null)}\n</DL><p>`;
  downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), 'linkgarden-bookmarks.html');
}

function validateBackupObject(value) {
  if (!value || value.format !== 'linkgarden-backup' || value.schemaVersion !== 1) {
    throw new Error('This is not a supported LinkGarden backup (expected schema version 1).');
  }
  if (!Array.isArray(value.folders) || !Array.isArray(value.bookmarks)) {
    throw new Error('The backup is missing its folders or bookmarks collection.');
  }
  if (value.folders.length > 5000 || value.bookmarks.length > 20000) {
    throw new Error('This backup is larger than the Phase 1 import safety limit.');
  }
}

// Keep imports responsive without overwhelming the free backend. URLs are
// de-duplicated before work is queued; the database's unique constraint still
// catches a duplicate saved by another client during the import.
async function insertImportedBookmarks(records, userId) {
  const result = {
    bookmarksCreated: 0,
    duplicatesSkipped: 0,
    rowFailures: 0,
    tagFailures: 0,
  };
  let nextIndex = 0;
  const workerCount = Math.min(4, records.length);

  async function worker() {
    while (nextIndex < records.length) {
      const record = records[nextIndex];
      nextIndex += 1;

      try {
        const created = await createBookmark(userId, record.input);
        result.bookmarksCreated += 1;

        if (record.tags?.length) {
          try {
            await replaceBookmarkTags(created, record.tags);
          } catch (error) {
            result.tagFailures += 1;
            console.warn('A bookmark was imported, but its tags need attention.', error);
          }
        }
      } catch (error) {
        if (error.code === '23505') result.duplicatesSkipped += 1;
        else {
          result.rowFailures += 1;
          console.warn('A bookmark row could not be imported.', error);
        }
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return result;
}

async function importJsonBackup(value, userId, currentLibrary) {
  validateBackupObject(value);

  const seenFolderIds = new Set();
  for (const folder of value.folders) {
    if (!folder || typeof folder.id !== 'string' || !folder.id.trim() || !String(folder.name ?? '').trim()) {
      throw new Error('The backup contains a folder without a valid ID or name.');
    }
    if (seenFolderIds.has(folder.id)) {
      throw new Error('The backup contains duplicate folder IDs.');
    }
    seenFolderIds.add(folder.id);
  }

  const folderIdMap = new Map();
  const existingFolders = currentLibrary.folders.filter((folder) => !folder.deleted_at);
  const sourceFolders = value.folders;
  const pending = [...sourceFolders];
  let foldersCreated = 0;

  // Resolve parent folders before their children. A malformed or circular
  // backup is stopped after a bounded number of passes rather than looping.
  for (let pass = 0; pending.length && pass <= sourceFolders.length; pass += 1) {
    let madeProgress = false;

    for (let index = pending.length - 1; index >= 0; index -= 1) {
      const source = pending[index];
      const parentId = source.parentId ? folderIdMap.get(source.parentId) : null;
      if (source.parentId && !parentId) continue;

      const existing = existingFolders.find((folder) =>
        folder.name.toLowerCase() === String(source.name).toLowerCase() &&
        folder.parent_id === parentId,
      );

      if (existing) {
        folderIdMap.set(source.id, existing.id);
      } else {
        const created = await createFolder(userId, source.name, parentId);
        folderIdMap.set(source.id, created.id);
        existingFolders.push(created);
        foldersCreated += 1;
      }

      pending.splice(index, 1);
      madeProgress = true;
    }

    if (!madeProgress && pending.length) {
      throw new Error('The backup contains a missing or circular folder hierarchy. No more folders were imported.');
    }
  }

  const existingUrls = new Set(currentLibrary.bookmarks.map((bookmark) => bookmark.normalized_url));
  const records = [];
  let duplicatesSkipped = 0;
  let invalidSkipped = 0;

  for (const source of value.bookmarks) {
    if (!source || typeof source !== 'object') {
      invalidSkipped += 1;
      continue;
    }

    let normalizedUrl;
    try {
      normalizedUrl = normalizeImportedUrl(source.url);
    } catch {
      invalidSkipped += 1;
      continue;
    }

    if (existingUrls.has(normalizedUrl)) {
      duplicatesSkipped += 1;
      continue;
    }
    existingUrls.add(normalizedUrl);

    let folderId = null;
    if (source.folderId) {
      folderId = folderIdMap.get(source.folderId) ?? null;
      if (!folderId) {
        invalidSkipped += 1;
        continue;
      }
    }

    const rawTags = Array.isArray(source.tags) ? source.tags.join(',') : '';
    records.push({
      input: {
        title: (String(source.title ?? '').trim() || new URL(normalizedUrl).hostname).slice(0, 300),
        url: normalizedUrl,
        description: String(source.description ?? '').slice(0, 2000),
        notes: String(source.notes ?? '').slice(0, 10000),
        folderId,
        isFavorite: source.isFavorite === true || source.isFavorite === 'true' || source.isFavorite === 1,
        createdAt: source.createdAt,
      },
      tags: normaliseImportedTags(rawTags),
    });
  }

  const imported = await insertImportedBookmarks(records, userId);
  return {
    foldersCreated,
    duplicatesSkipped: duplicatesSkipped + imported.duplicatesSkipped,
    invalidSkipped,
    ...imported,
    note: 'LinkGarden JSON imports restore items from Trash as active items in this library.',
  };
}

async function importHtmlBookmarks(text, userId, currentLibrary) {
  const document = new DOMParser().parseFromString(text, 'text/html');
  const anchors = [...document.querySelectorAll('a[href]')];
  const existingUrls = new Set(currentLibrary.bookmarks.map((bookmark) => bookmark.normalized_url));
  const records = [];
  let duplicatesSkipped = 0;
  let invalidSkipped = 0;

  for (const anchor of anchors) {
    let normalizedUrl;
    try {
      normalizedUrl = normalizeImportedUrl(anchor.getAttribute('href'));
    } catch {
      invalidSkipped += 1;
      continue;
    }

    if (existingUrls.has(normalizedUrl)) {
      duplicatesSkipped += 1;
      continue;
    }
    existingUrls.add(normalizedUrl);

    const title = ((anchor.textContent ?? '').trim() || new URL(normalizedUrl).hostname).slice(0, 300);
    records.push({
      input: {
        title,
        url: normalizedUrl,
        description: '',
        notes: '',
        folderId: null,
        isFavorite: false,
        createdAt: parseImportedDate(anchor.getAttribute('add_date')),
      },
      tags: normaliseImportedTags(anchor.getAttribute('tags') ?? ''),
    });
  }

  const imported = await insertImportedBookmarks(records, userId);
  return {
    foldersCreated: 0,
    duplicatesSkipped: duplicatesSkipped + imported.duplicatesSkipped,
    invalidSkipped,
    ...imported,
    note: 'HTML imports bring links into Inbox. Folder hierarchy is not reconstructed by the Phase 1 HTML importer.',
  };
}

function parseImportedDate(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return undefined;

  if (/^\d{9,10}(?:\.\d+)?$/.test(raw)) {
    const date = new Date(Number(raw) * 1000);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }

  if (/^\d{13}$/.test(raw)) {
    const date = new Date(Number(raw));
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }

  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function normaliseImportedTags(value) {
  return [...new Set(String(value ?? '')
    .split(/[,;]/)
    .map((tag) => tag.trim().replace(/^#/, '').toLowerCase())
    .map((tag) => tag.replace(/[^a-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, ''))
    .filter((tag) => /^[a-z0-9][a-z0-9_-]{0,39}$/.test(tag)))];
}

async function importCsvBookmarks(text, userId, currentLibrary) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('The CSV does not contain any bookmark rows.');

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const column = (...names) => names.map((name) => headers.indexOf(name)).find((index) => index >= 0) ?? -1;
  const urlColumn = column('url', 'link');
  if (urlColumn < 0) throw new Error('The CSV needs a column named "url".');

  if (rows.length - 1 > 20000) {
    throw new Error('This CSV has more than 20,000 rows. Split it into smaller files and import them one at a time.');
  }

  const columns = {
    title: column('title', 'name'),
    note: column('note', 'notes'),
    description: column('excerpt', 'description'),
    folder: column('folder', 'collection'),
    tags: column('tags', 'tag'),
    created: column('created', 'created_at', 'date_added', 'time_added'),
    favorite: column('favorite', 'is_favorite', 'favourite'),
  };

  const existingUrls = new Set(currentLibrary.bookmarks.map((bookmark) => bookmark.normalized_url));
  const activeFolders = currentLibrary.folders.filter((folder) => !folder.deleted_at);
  const folderLookup = new Map();
  for (const folder of activeFolders) {
    folderLookup.set(`${folder.parent_id ?? 'root'}\u0000${folder.name.toLowerCase()}`, folder.id);
  }

  async function getOrCreateFolderPath(rawPath) {
    const parts = String(rawPath ?? '')
      .split('/')
      .map((part) => part.trim())
      .filter(Boolean);

    if (!parts.length) return null;
    if (parts.length > 20) throw new Error('The CSV contains a folder path deeper than 20 levels.');

    let parentId = null;
    for (const name of parts) {
      if (name.length > 60) throw new Error('A CSV folder name exceeds 60 characters.');
      const key = `${parentId ?? 'root'}\u0000${name.toLowerCase()}`;
      let folderId = folderLookup.get(key);
      if (!folderId) {
        const created = await createFolder(userId, name, parentId);
        folderId = created.id;
        folderLookup.set(key, folderId);
      }
      parentId = folderId;
    }
    return parentId;
  }

  const records = [];
  let duplicatesSkipped = 0;
  let invalidSkipped = 0;
  let rowFailures = 0;

  for (const row of rows.slice(1)) {
    const get = (index) => index >= 0 ? String(row[index] ?? '').trim() : '';
    const rawUrl = get(urlColumn);
    if (!rawUrl) {
      invalidSkipped += 1;
      continue;
    }

    let normalizedUrl;
    try {
      normalizedUrl = normalizeImportedUrl(rawUrl);
    } catch {
      invalidSkipped += 1;
      continue;
    }

    if (existingUrls.has(normalizedUrl)) {
      duplicatesSkipped += 1;
      continue;
    }
    existingUrls.add(normalizedUrl);

    try {
      const folderId = await getOrCreateFolderPath(get(columns.folder));
      const title = get(columns.title).slice(0, 300) || new URL(normalizedUrl).hostname;
      const note = get(columns.note).slice(0, 10000);
      const description = get(columns.description).slice(0, 2000);
      const favoriteValue = get(columns.favorite).toLowerCase();
      records.push({
        input: {
          title,
          url: normalizedUrl,
          description,
          notes: note,
          folderId,
          isFavorite: ['true', '1', 'yes', 'y'].includes(favoriteValue),
          createdAt: parseImportedDate(get(columns.created)),
        },
        tags: normaliseImportedTags(get(columns.tags)),
      });
    } catch (error) {
      existingUrls.delete(normalizedUrl);
      rowFailures += 1;
      console.warn('A CSV row could not be prepared for import.', error);
    }
  }

  const imported = await insertImportedBookmarks(records, userId);
  const initialFolderKeys = new Set(activeFolders.map((folder) => `${folder.parent_id ?? 'root'}\u0000${folder.name.toLowerCase()}`));
  const foldersCreated = [...folderLookup.keys()].filter((key) => !initialFolderKeys.has(key)).length;

  return {
    foldersCreated,
    duplicatesSkipped: duplicatesSkipped + imported.duplicatesSkipped,
    invalidSkipped,
    rowFailures: rowFailures + imported.rowFailures,
    tagFailures: imported.tagFailures,
    bookmarksCreated: imported.bookmarksCreated,
    note: 'CSV folder paths, tags, notes, descriptions, favourites and saved dates are imported when those columns exist.',
  };
}

export async function importBackupFile(file, userId, currentLibrary) {
  if (!file) throw new Error('Choose a backup file first.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Import files must be 20 MB or smaller.');

  const text = await file.text();
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
    return importHtmlBookmarks(text, userId, currentLibrary);
  }

  if (lowerName.endsWith('.csv')) {
    return importCsvBookmarks(text, userId, currentLibrary);
  }

  if (!lowerName.endsWith('.json')) {
    throw new Error('Choose a LinkGarden JSON backup, CSV export or browser bookmark HTML file.');
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('The JSON file is invalid or incomplete.');
  }

  return importJsonBackup(parsed, userId, currentLibrary);
}
