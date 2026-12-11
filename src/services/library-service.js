import { supabase } from '../lib/supabase.js';
import { normalizeUrl, validateBookmarkInput } from '../lib/validation.js';

const PAGE_SIZE = 500;

const TABLE_CONFIG = {
  bookmarks: {
    columns: 'id,user_id,folder_id,title,url,normalized_url,description,notes,is_favorite,created_at,updated_at,deleted_at,version',
    order: ['created_at', 'id'],
  },
  folders: {
    columns: 'id,user_id,name,parent_id,created_at,updated_at,deleted_at,version',
    order: ['created_at', 'id'],
  },
  tags: {
    columns: 'id,user_id,name,created_at',
    order: ['created_at', 'id'],
  },
  bookmark_tags: {
    columns: 'user_id,bookmark_id,tag_id,created_at',
    order: ['created_at', 'bookmark_id', 'tag_id'],
  },
};

function makeAppError(message, code = 'APP_ERROR', original = null) {
  const error = new Error(message);
  error.code = code;
  error.original = original;
  return error;
}

function throwSupabaseError(error, context = 'The operation failed') {
  if (!error) return;

  let message = error.message || context;
  if (error.code === '23505') {
    message = context.includes('bookmark')
      ? 'This URL is already in your library. Check All Bookmarks or Trash.'
      : 'A folder with that name already exists at this level.';
  } else if (error.code === '23503') {
    message = 'The selected folder no longer exists or is no longer available. Refresh and try again.';
  } else if (error.code === '23514') {
    message = error.message || 'That folder move is not allowed.';
  } else if (error.code === '42501') {
    message = 'You are not authorised to perform that operation. Sign in again and retry.';
  } else if (error.code === 'P0001' || error.code === 'P0002') {
    message = error.message;
  } else if (error.code === '22023') {
    message = error.message;
  }

  throw makeAppError(message, error.code || 'SUPABASE_ERROR', error);
}

async function fetchAllRows(tableName) {
  const config = TABLE_CONFIG[tableName];
  if (!config) throw new Error(`Unknown library table: ${tableName}`);

  const rows = [];
  let offset = 0;

  while (true) {
    let query = supabase
      .from(tableName)
      .select(config.columns);

    for (const column of config.order) {
      query = query.order(column, { ascending: true });
    }

    const { data, error } = await query.range(offset, offset + PAGE_SIZE - 1);
    if (error) throwSupabaseError(error, `Could not load ${tableName}`);

    const page = data ?? [];
    rows.push(...page);

    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return rows;
}

export async function loadLibrary() {
  if (!supabase) throw new Error('Supabase is not configured.');

  const [bookmarks, folders, tags, bookmarkTags] = await Promise.all([
    fetchAllRows('bookmarks'),
    fetchAllRows('folders'),
    fetchAllRows('tags'),
    fetchAllRows('bookmark_tags'),
  ]);

  return {
    bookmarks,
    folders,
    tags,
    bookmarkTags,
    loadedAt: new Date().toISOString(),
  };
}

export async function createBookmark(userId, rawInput) {
  const input = validateBookmarkInput(rawInput);
  const payload = {
    user_id: userId,
    title: input.title,
    url: input.url,
    normalized_url: input.normalized_url,
    description: input.description,
    notes: input.notes,
    folder_id: input.folder_id,
    is_favorite: input.is_favorite,
  };

  if (rawInput.createdAt) {
    const createdDate = new Date(rawInput.createdAt);
    if (!Number.isNaN(createdDate.getTime())) {
      payload.created_at = createdDate.toISOString();
    }
  }

  const { data, error } = await supabase
    .from('bookmarks')
    .insert(payload)
    .select(TABLE_CONFIG.bookmarks.columns)
    .single();

  if (error) throwSupabaseError(error, 'Could not create bookmark');
  return data;
}

export async function updateBookmark(bookmark, rawInput) {
  const input = validateBookmarkInput(rawInput);
  const payload = {
    title: input.title,
    url: input.url,
    normalized_url: input.normalized_url,
    description: input.description,
    notes: input.notes,
    folder_id: input.folder_id,
    is_favorite: input.is_favorite,
  };

  const { data, error } = await supabase
    .from('bookmarks')
    .update(payload)
    .eq('id', bookmark.id)
    .eq('version', bookmark.version)
    .is('deleted_at', null)
    .select(TABLE_CONFIG.bookmarks.columns)
    .maybeSingle();

  if (error) throwSupabaseError(error, 'Could not update bookmark');
  if (!data) {
    throw makeAppError(
      'This bookmark changed on another device or was moved to Trash. Your edits were not applied. Refresh the library and try again.',
      'VERSION_CONFLICT',
    );
  }

  return data;
}

export async function replaceBookmarkTags(bookmark, tagNames) {
  const { error } = await supabase.rpc('replace_bookmark_tags', {
    p_bookmark_id: bookmark.id,
    p_tag_names: tagNames,
    p_expected_version: bookmark.version,
  });

  if (error) throwSupabaseError(error, 'Could not update bookmark tags');
}

export async function softDeleteBookmark(bookmark) {
  const { data, error } = await supabase
    .from('bookmarks')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', bookmark.id)
    .eq('version', bookmark.version)
    .is('deleted_at', null)
    .select('id,version,deleted_at')
    .maybeSingle();

  if (error) throwSupabaseError(error, 'Could not move bookmark to Trash');
  if (!data) {
    throw makeAppError('This bookmark changed on another device. Refresh before trying again.', 'VERSION_CONFLICT');
  }
}

export async function restoreBookmark(bookmark, folderId = null) {
  const { data, error } = await supabase
    .from('bookmarks')
    .update({ deleted_at: null, folder_id: folderId })
    .eq('id', bookmark.id)
    .eq('version', bookmark.version)
    .not('deleted_at', 'is', null)
    .select('id,version,deleted_at,folder_id')
    .maybeSingle();

  if (error) throwSupabaseError(error, 'Could not restore bookmark');
  if (!data) {
    throw makeAppError('This bookmark changed on another device. Refresh before trying again.', 'VERSION_CONFLICT');
  }
}

export async function setBookmarkFavorite(bookmark, isFavorite) {
  const { data, error } = await supabase
    .from('bookmarks')
    .update({ is_favorite: Boolean(isFavorite) })
    .eq('id', bookmark.id)
    .eq('version', bookmark.version)
    .is('deleted_at', null)
    .select('id,version,is_favorite')
    .maybeSingle();

  if (error) throwSupabaseError(error, 'Could not update favourite');
  if (!data) {
    throw makeAppError('This bookmark changed on another device. Refresh before trying again.', 'VERSION_CONFLICT');
  }
}

export async function createFolder(userId, rawName, parentId = null) {
  const name = String(rawName ?? '').trim();
  if (!name) throw new Error('Enter a folder name.');
  if (name.length > 60) throw new Error('Folder names must be 60 characters or fewer.');

  const { data, error } = await supabase
    .from('folders')
    .insert({
      user_id: userId,
      name,
      parent_id: parentId || null,
    })
    .select(TABLE_CONFIG.folders.columns)
    .single();

  if (error) throwSupabaseError(error, 'Could not create folder');
  return data;
}

export async function updateFolder(folder, rawName, parentId = null) {
  const name = String(rawName ?? '').trim();
  if (!name) throw new Error('Enter a folder name.');
  if (name.length > 60) throw new Error('Folder names must be 60 characters or fewer.');

  const { data, error } = await supabase
    .from('folders')
    .update({ name, parent_id: parentId || null })
    .eq('id', folder.id)
    .eq('version', folder.version)
    .is('deleted_at', null)
    .select(TABLE_CONFIG.folders.columns)
    .maybeSingle();

  if (error) throwSupabaseError(error, 'Could not update folder');
  if (!data) {
    throw makeAppError('This folder changed on another device. Refresh before trying again.', 'VERSION_CONFLICT');
  }
  return data;
}

export async function softDeleteEmptyFolder(folder) {
  const { error } = await supabase.rpc('soft_delete_empty_folder', {
    p_folder_id: folder.id,
    p_expected_version: folder.version,
  });

  if (error) throwSupabaseError(error, 'Could not move folder to Trash');
}

export async function restoreFolder(folder) {
  const { error } = await supabase.rpc('restore_folder', {
    p_folder_id: folder.id,
    p_expected_version: folder.version,
  });

  if (error) throwSupabaseError(error, 'Could not restore folder');
}

export function normalizeImportedUrl(value) {
  return normalizeUrl(value);
}
