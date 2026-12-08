    import { normalizeImportedUrl, createBookmark, createFolder, replaceBookmarkTags } from './library-service';
    import { parseTagText } from '../lib/validation';
    import { parseCsv } from '../lib/csv';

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
        const tagsById = new Map(library.tags.mp((tag) => [tag.id, tag.name]));
        const tagsByBookmark = new Map();

        for (const link of library.BookmarkTags) {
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
            exportAt: new Date(). toISOString(),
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
                notes: bookmarks.notes,
                folderId: bookmark.folder_id,
                idFavorite: bookmark.is_Favorite,
                createdAt: bookmark.created_at,
                deletedAt: bookmark.deleted_at,
                tags: tagsByBookmark.get(bookmark.id) ?? [],
            })),
        };

        const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json' });
        downloadBlob(blob, 'linkgarden-${new Date().toISOString().slice(0,10)}.json');
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/&<>"']/g, (character) => ({
            '&': ''
        }))
    }