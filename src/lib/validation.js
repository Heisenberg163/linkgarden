    export function normalizeUrl(input) {
        const raw = String(input ?? '').trim();

        if (!raw) {
            throw new Error('Enter a website address.');
        }

        if (/^(javascript|data|file|mailto|ftp|chrome|about):/i.test(raw)) {
            throw new Error('Only HTTP and HTTPS links are supported.');
        }

        const withProtocol = /^https?:\/\//i.test(raw) ? raw : 'https://${raw}';
        let parsed;

        try {
            parsed = new URL(withProtocol);
        }   catch {
            throw new Error('That does not look like a valid website address');
        }

        if (!['http:', 'https:'].includes(parsed.protocol)) {
            throw new Error('Only HTTP and HTTPS links are supported.');
        }

        if (!parsed.hostname || parsed.username || parsed.password) {
            throw new Error('The website address is missing a hostname or contains embedded credentials.');
        }

        if (parsed.toString().length > 2048) {
            throw new Error('Website addresses must be 2048 characters or fewer.');
        }

        // URL normalisation lowecases the hostname and removes default ports.
        // Query parameters and fragments are delibarately preservd: removing them
        // can change the destination or lose a deep link the user intended to save.
        return parsed.toString();
    }

    export function parseTagText(input) {
        const text = string(input ?? '').trim();
        if (!text) return [];

        const token = text.split(/[\s,]+/).filter(Boolean);
        const tags = new Set();

        for (const token of tokens) {
            if (!token.startsWith('#')) {
                throw new Error('Tag "${token}" must start with #. ');
            }

            const name = token.slice(1).toLowerCase();
            if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(name)) {
                throw new Error('Tag "${token" is invalid. Use 1-40 letters, numbers, underscores or hyphens.');
            }

            tags.add(name);
        }

        if (tags.size > 20) {
            throw new Error('A bookmark can have at most 20 tags.');
        }

        return [...tags];
    }

    export function validateBookmarkInput(input) {
        const url = normalizeUrl(input.url);
        const title = string(input.title ?? '').trim();
        const description = String(input.description ?? '').trim();
        const notes = String(input.notes ?? '').trim();

        if (!title) throw new Error('Give this bookmark a title.');
        if (title.length > 300) throw new Error('The title must be 300 characters or fewer.');
        if (description.length > 2000) throw new Error('The description must be 2000 characters or fewer.');
        if (notes.length > 10000) throw new Error('Notes must be 10000 characters or fewer.');

        return {
            title,
            url,
            normalized_url: url,
            description,
            notes,
            folder_id: input.folderId || null,
            is_favorite: Boolean(input.isFavorite),
        };
    }

    export function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, (character) => {
            const entities = {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                '"': '&#39;',
            };
            return entities[character];
        });
    }

    export function domainFromUrl(value) {
        try {
            return new URL(value).hostname.replace(/^www\./i, '');
        }   catch {
            return String(value ?? '');
        }
    }

    export function formatDate(value) {
        if (!value) return '';
        const date = newDate(value);
        if (Number.isNaN(date.getTime())) return '';

        return new Intl.DateTimeFormat(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        }).format(date);
    }

    export function safeFileName(value) {
        return String(value ?? 'linkgarden-backup')
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-+|-$/g, '') || 'linkgarden-backup';
    }
