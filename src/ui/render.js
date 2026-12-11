import { escapeHtml, domainFromUrl, formatDate } from '../lib/validation.js';

function icon(name) {
  const symbols = {
    all: '▦',
    inbox: '↳',
    favorites: '★',
    trash: '⌫',
    folder: '▰',
    tag: '#',
    search: '⌕',
    add: '+',
    edit: '✎',
    external: '↗',
    restore: '↶',
    settings: '⚙',
  };
  return symbols[name] ?? '·';
}

function getBookmarkTags(bookmarkId, library) {
  const tagsById = new Map(library.tags.map((tag) => [tag.id, tag]));
  return library.bookmarkTags
    .filter((link) => link.bookmark_id === bookmarkId)
    .map((link) => tagsById.get(link.tag_id))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

function getFolderPath(folderId, folders) {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const parts = [];
  const visited = new Set();
  let current = byId.get(folderId);

  while (current && !visited.has(current.id) && parts.length < 20) {
    visited.add(current.id);
    parts.unshift(current.name);
    current = current.parent_id ? byId.get(current.parent_id) : null;
  }

  return parts.join(' / ') || 'Inbox';
}

function renderFolderTree(folders, currentParentId = null, activeView = {}) {
  const children = folders.filter((folder) => folder.parent_id === currentParentId && !folder.deleted_at);
  if (!children.length) return '';

  return `<ul class="folder-tree">${children.map((folder) => {
    const active = activeView.type === 'folder' && activeView.id === folder.id;
    return `
      <li>
        <div class="folder-row">
          <button class="nav-item folder-nav ${active ? 'active' : ''}" data-action="select-view" data-view="folder" data-id="${escapeHtml(folder.id)}" title="${escapeHtml(folder.name)}">
            <span class="nav-icon">${icon('folder')}</span>
            <span class="nav-label">${escapeHtml(folder.name)}</span>
          </button>
          <button class="folder-edit-button" data-action="edit-folder" data-id="${escapeHtml(folder.id)}" aria-label="Edit ${escapeHtml(folder.name)}" title="Edit folder">···</button>
        </div>
        ${renderFolderTree(folders, folder.id, activeView)}
      </li>`;
  }).join('')}</ul>`;
}

function renderSidebar(state) {
  const { library, view } = state;
  const activeFolders = library.folders.filter((folder) => !folder.deleted_at);
  const activeBookmarks = library.bookmarks.filter((bookmark) => !bookmark.deleted_at);
  const inboxCount = activeBookmarks.filter((bookmark) => !bookmark.folder_id).length;
  const favoriteCount = activeBookmarks.filter((bookmark) => bookmark.is_favorite).length;
  const trashCount = library.bookmarks.filter((bookmark) => bookmark.deleted_at).length
    + library.folders.filter((folder) => folder.deleted_at).length;

  const tagCounts = new Map();
  const activeIds = new Set(activeBookmarks.map((bookmark) => bookmark.id));
  for (const link of library.bookmarkTags) {
    if (!activeIds.has(link.bookmark_id)) continue;
    tagCounts.set(link.tag_id, (tagCounts.get(link.tag_id) ?? 0) + 1);
  }

  const usedTags = library.tags
    .filter((tag) => (tagCounts.get(tag.id) ?? 0) > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  return `
    <aside class="sidebar ${state.mobileNavOpen ? 'mobile-open' : ''}">
      <a class="brand" href="#" aria-label="LinkGarden home" data-action="select-view" data-view="all">
        <span class="brand-mark">L</span>
        <span><strong>LinkGarden</strong><small>your link library</small></span>
      </a>

      <div class="sidebar-scroll">
        <p class="sidebar-heading">LIBRARY</p>
        <nav class="primary-nav" aria-label="Main library views">
          <button class="nav-item ${view.type === 'all' ? 'active' : ''}" data-action="select-view" data-view="all">
            <span class="nav-icon">${icon('all')}</span><span class="nav-label">All bookmarks</span><span class="nav-count">${activeBookmarks.length}</span>
          </button>
          <button class="nav-item ${view.type === 'inbox' ? 'active' : ''}" data-action="select-view" data-view="inbox">
            <span class="nav-icon">${icon('inbox')}</span><span class="nav-label">Inbox</span><span class="nav-count">${inboxCount}</span>
          </button>
          <button class="nav-item ${view.type === 'favorites' ? 'active' : ''}" data-action="select-view" data-view="favorites">
            <span class="nav-icon">${icon('favorites')}</span><span class="nav-label">Favourites</span><span class="nav-count">${favoriteCount}</span>
          </button>
          <button class="nav-item ${view.type === 'trash' ? 'active' : ''}" data-action="select-view" data-view="trash">
            <span class="nav-icon">${icon('trash')}</span><span class="nav-label">Trash</span><span class="nav-count">${trashCount}</span>
          </button>
        </nav>

        <div class="sidebar-section-heading">
          <p class="sidebar-heading">FOLDERS</p>
          <button class="icon-button tiny" data-action="add-folder" aria-label="Create folder" title="Create folder">+</button>
        </div>
        <nav aria-label="Folders">
          ${activeFolders.some((folder) => !folder.parent_id)
            ? renderFolderTree(activeFolders, null, view)
            : '<p class="sidebar-empty">Your folders will appear here.</p>'}
        </nav>

        <div class="sidebar-section-heading tag-heading">
          <p class="sidebar-heading">TAGS</p>
          <span class="sidebar-mini-count">${usedTags.length}</span>
        </div>
        <nav class="tag-nav" aria-label="Tags">
          ${usedTags.length ? usedTags.map((tag) => `
            <button class="tag-nav-item ${view.type === 'tag' && view.id === tag.id ? 'active' : ''}" data-action="select-view" data-view="tag" data-id="${escapeHtml(tag.id)}">
              <span>#${escapeHtml(tag.name)}</span><span>${tagCounts.get(tag.id)}</span>
            </button>`).join('') : '<p class="sidebar-empty">Tags appear as you organise links.</p>'}
        </nav>
      </div>

      <div class="sidebar-footer">
        <div class="user-avatar">${escapeHtml((state.user.email ?? 'U').slice(0, 1).toUpperCase())}</div>
        <div class="user-details"><strong>${escapeHtml(state.user.email ?? 'Signed in')}</strong><small>Personal library</small></div>
        <button class="icon-button" data-action="sign-out" title="Sign out" aria-label="Sign out">↗</button>
      </div>
    </aside>`;
}

function getVisibleBookmarks(state) {
  const { library, view } = state;
  let bookmarks = library.bookmarks;

  if (view.type === 'trash') {
    bookmarks = bookmarks.filter((bookmark) => Boolean(bookmark.deleted_at));
  } else {
    bookmarks = bookmarks.filter((bookmark) => !bookmark.deleted_at);
  }

  if (view.type === 'inbox') bookmarks = bookmarks.filter((bookmark) => !bookmark.folder_id);
  if (view.type === 'favorites') bookmarks = bookmarks.filter((bookmark) => bookmark.is_favorite);
  if (view.type === 'folder') bookmarks = bookmarks.filter((bookmark) => bookmark.folder_id === view.id);

  if (view.type === 'tag') {
    const linkedBookmarkIds = new Set(
      library.bookmarkTags
        .filter((link) => link.tag_id === view.id)
        .map((link) => link.bookmark_id),
    );
    bookmarks = bookmarks.filter((bookmark) => linkedBookmarkIds.has(bookmark.id));
  }

  const query = state.search.trim().toLowerCase();
  if (query) {
    bookmarks = bookmarks.filter((bookmark) => {
      const tags = getBookmarkTags(bookmark.id, library).map((tag) => tag.name).join(' ');
      const haystack = [bookmark.title, bookmark.url, bookmark.description, bookmark.notes, tags]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }

  const sorters = {
    newest: (a, b) => new Date(b.created_at) - new Date(a.created_at),
    updated: (a, b) => new Date(b.updated_at) - new Date(a.updated_at),
    oldest: (a, b) => new Date(a.created_at) - new Date(b.created_at),
    title: (a, b) => a.title.localeCompare(b.title),
  };

  return [...bookmarks].sort(sorters[state.sort] ?? sorters.newest);
}

function getViewHeading(state) {
  const { view, library } = state;
  if (view.type === 'all') return ['All bookmarks', 'Everything you have saved, in one place.'];
  if (view.type === 'inbox') return ['Inbox', 'Links waiting for a home.'];
  if (view.type === 'favorites') return ['Favourites', 'The links you want close at hand.'];
  if (view.type === 'trash') return ['Trash', 'Deleted bookmarks and folders can be restored from here.'];
  if (view.type === 'folder') {
    const folder = library.folders.find((item) => item.id === view.id);
    return [folder?.name ?? 'Folder', folder ? getFolderPath(folder.id, library.folders) : 'This folder may have been moved.'];
  }
  if (view.type === 'tag') {
    const tag = library.tags.find((item) => item.id === view.id);
    return [`#${tag?.name ?? 'tag'}`, 'Bookmarks carrying this tag.'];
  }
  return ['Your library', 'Your saved links.'];
}

function renderBookmarkCard(bookmark, state) {
  const tags = getBookmarkTags(bookmark.id, state.library);
  const folderPath = bookmark.folder_id
    ? getFolderPath(bookmark.folder_id, state.library.folders.filter((folder) => !folder.deleted_at))
    : 'Inbox';

  if (bookmark.deleted_at) {
    return `
      <article class="bookmark-card in-trash" data-bookmark-card="${escapeHtml(bookmark.id)}">
        <div class="bookmark-meta"><span class="domain-label">${escapeHtml(domainFromUrl(bookmark.url))}</span><span class="trash-label">In Trash</span></div>
        <h3>${escapeHtml(bookmark.title)}</h3>
        <p class="bookmark-description">${escapeHtml(bookmark.description || bookmark.url)}</p>
        <div class="bookmark-footer"><span>Deleted ${escapeHtml(formatDate(bookmark.deleted_at))}</span><button class="button button-small button-secondary" data-action="restore-bookmark" data-id="${escapeHtml(bookmark.id)}">${icon('restore')} Restore</button></div>
      </article>`;
  }

  return `
    <article class="bookmark-card" data-bookmark-card="${escapeHtml(bookmark.id)}">
      <div class="bookmark-meta">
        <span class="domain-label"><span class="domain-dot"></span>${escapeHtml(domainFromUrl(bookmark.url))}</span>
        <button class="favorite-button ${bookmark.is_favorite ? 'is-favorite' : ''}" data-action="toggle-favorite" data-id="${escapeHtml(bookmark.id)}" aria-label="${bookmark.is_favorite ? 'Remove from favourites' : 'Add to favourites'}" title="${bookmark.is_favorite ? 'Remove from favourites' : 'Add to favourites'}">★</button>
      </div>
      <h3><a href="${escapeHtml(bookmark.url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escapeHtml(bookmark.title)}</a></h3>
      ${bookmark.description ? `<p class="bookmark-description">${escapeHtml(bookmark.description)}</p>` : '<p class="bookmark-description muted-description">No description added yet.</p>'}
      ${tags.length ? `<div class="bookmark-tags">${tags.map((tag) => `<button class="tag-pill" data-action="select-view" data-view="tag" data-id="${escapeHtml(tag.id)}">#${escapeHtml(tag.name)}</button>`).join('')}</div>` : ''}
      <div class="bookmark-footer">
        <span class="folder-location">${icon('folder')} ${escapeHtml(folderPath)}</span>
        <span class="saved-date">${escapeHtml(formatDate(bookmark.created_at))}</span>
        <div class="card-actions">
          <button class="icon-button" data-action="edit-bookmark" data-id="${escapeHtml(bookmark.id)}" aria-label="Edit bookmark" title="Edit">✎</button>
          <button class="icon-button danger-hover" data-action="trash-bookmark" data-id="${escapeHtml(bookmark.id)}" aria-label="Move bookmark to Trash" title="Move to Trash">⌫</button>
        </div>
      </div>
    </article>`;
}

function folderOptions(folders, selectedId = null, excludeIds = new Set()) {
  const active = folders.filter((folder) => !folder.deleted_at && !excludeIds.has(folder.id));
  const output = ['<option value="">Inbox (no folder)</option>'];

  function walk(parentId, depth = 0) {
    if (depth > 20) return;
    const children = active.filter((folder) => folder.parent_id === parentId);
    for (const folder of children) {
      const selected = folder.id === selectedId ? 'selected' : '';
      const prefix = depth ? `${'— '.repeat(depth)}` : '';
      output.push(`<option value="${escapeHtml(folder.id)}" ${selected}>${escapeHtml(prefix + folder.name)}</option>`);
      walk(folder.id, depth + 1);
    }
  }

  walk(null);
  return output.join('');
}

function getDescendantIds(folderId, folders) {
  const result = new Set([folderId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const folder of folders) {
      if (folder.parent_id && result.has(folder.parent_id) && !result.has(folder.id)) {
        result.add(folder.id);
        changed = true;
      }
    }
  }
  return result;
}

function renderTrashedFolderCard(folder, library) {
  const parent = library.folders.find((item) => item.id === folder.parent_id);
  const formerLocation = parent ? `Former parent: ${parent.name}` : 'Formerly a top-level folder';
  return `
    <article class="bookmark-card in-trash" data-folder-card="${escapeHtml(folder.id)}">
      <div class="bookmark-meta"><span class="domain-label">Deleted folder</span><span class="trash-label">In Trash</span></div>
      <h3>${escapeHtml(folder.name)}</h3>
      <p class="bookmark-description">${escapeHtml(formerLocation)}</p>
      <div class="bookmark-footer"><span>Deleted ${escapeHtml(formatDate(folder.deleted_at))}</span><button class="button button-small button-secondary" data-action="restore-folder" data-id="${escapeHtml(folder.id)}">${icon('restore')} Restore folder</button></div>
    </article>`;
}

function renderBookmarkModal(state) {
  const modal = state.modal;
  const editing = modal.mode === 'edit';
  const bookmark = editing ? state.library.bookmarks.find((item) => item.id === modal.bookmarkId) : null;
  if (editing && !bookmark) return '';

  const tags = editing
    ? getBookmarkTags(bookmark.id, state.library).map((tag) => `#${tag.name}`).join(' ')
    : '';
  const defaultFolderId = bookmark?.folder_id ?? (state.view.type === 'folder' ? state.view.id : null);

  return `
    <div class="modal-backdrop" data-action="close-modal-backdrop">
      <section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="bookmark-modal-title">
        <div class="modal-header"><div><p class="eyebrow">YOUR LIBRARY</p><h2 id="bookmark-modal-title">${editing ? 'Edit bookmark' : 'Save a new link'}</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
        <form id="bookmark-form" class="modal-form">
          <label class="field-label" for="bookmark-title">Title</label>
          <input class="text-input" id="bookmark-title" name="title" maxlength="300" required placeholder="Give this link a name" value="${escapeHtml(bookmark?.title ?? '')}" />

          <label class="field-label" for="bookmark-url">Website URL</label>
          <input class="text-input" id="bookmark-url" name="url" type="text" inputmode="url" required placeholder="https://example.com/article" value="${escapeHtml(bookmark?.url ?? '')}" />

          <label class="field-label" for="bookmark-description">Description <span>Optional</span></label>
          <textarea class="text-input text-area" id="bookmark-description" name="description" maxlength="2000" rows="2" placeholder="What is this page about?">${escapeHtml(bookmark?.description ?? '')}</textarea>

          <label class="field-label" for="bookmark-notes">Your notes <span>Optional</span></label>
          <textarea class="text-input text-area" id="bookmark-notes" name="notes" maxlength="10000" rows="3" placeholder="Why did you save this? What should you remember?">${escapeHtml(bookmark?.notes ?? '')}</textarea>

          <div class="form-grid-two">
            <div><label class="field-label" for="bookmark-folder">Folder</label><select class="text-input" id="bookmark-folder" name="folderId">${folderOptions(state.library.folders, defaultFolderId)}</select></div>
            <div><label class="field-label" for="bookmark-tags">Tags</label><input class="text-input" id="bookmark-tags" name="tags" placeholder="#javascript #research" value="${escapeHtml(tags)}" /></div>
          </div>
          <p class="field-hint">Separate tags with spaces or commas. Example: #design #learning</p>

          <label class="check-row"><input type="checkbox" name="isFavorite" ${bookmark?.is_favorite ? 'checked' : ''} /><span>Mark as a favourite</span></label>
          <div class="modal-actions"><button type="button" class="button button-secondary" data-action="close-modal">Cancel</button><button type="submit" class="button button-primary">${editing ? 'Save changes' : 'Save bookmark'}</button></div>
        </form>
      </section>
    </div>`;
}

function renderFolderModal(state) {
  const modal = state.modal;
  const editing = modal.mode === 'edit';
  const folder = editing ? state.library.folders.find((item) => item.id === modal.folderId) : null;
  if (editing && !folder) return '';

  const excluded = editing ? getDescendantIds(folder.id, state.library.folders) : new Set();
  const parentId = editing ? folder.parent_id : (state.view.type === 'folder' ? state.view.id : null);

  return `
    <div class="modal-backdrop" data-action="close-modal-backdrop">
      <section class="modal-card modal-card-narrow" role="dialog" aria-modal="true" aria-labelledby="folder-modal-title">
        <div class="modal-header"><div><p class="eyebrow">ORGANISE YOUR LIBRARY</p><h2 id="folder-modal-title">${editing ? 'Edit folder' : 'Create folder'}</h2></div><button class="icon-button" data-action="close-modal" aria-label="Close">×</button></div>
        <form id="folder-form" class="modal-form">
          <label class="field-label" for="folder-name">Folder name</label>
          <input class="text-input" id="folder-name" name="name" maxlength="60" required placeholder="e.g. Programming" value="${escapeHtml(folder?.name ?? '')}" />
          <label class="field-label" for="folder-parent">Inside folder</label>
          <select class="text-input" id="folder-parent" name="parentId">${folderOptions(state.library.folders, parentId, excluded)}</select>
          <p class="field-hint">Choose Inbox to make this a top-level folder. Moving a folder inside one of its descendants is not allowed.</p>
          <div class="modal-actions">${editing ? `<button type="button" class="button button-danger-outline" data-action="delete-folder" data-id="${escapeHtml(folder.id)}">Move to Trash</button>` : ''}<span class="modal-actions-spacer"></span><button type="button" class="button button-secondary" data-action="close-modal">Cancel</button><button type="submit" class="button button-primary">${editing ? 'Save folder' : 'Create folder'}</button></div>
        </form>
      </section>
    </div>`;
}

function renderModal(state) {
  if (!state.modal) return '';
  if (state.modal.type === 'bookmark') return renderBookmarkModal(state);
  if (state.modal.type === 'folder') return renderFolderModal(state);
  return '';
}

function renderToast(toast) {
  if (!toast) return '';
  return `<div class="toast ${toast.type === 'error' ? 'toast-error' : toast.type === 'success' ? 'toast-success' : ''}" role="status">${escapeHtml(toast.message)}</div>`;
}

export function renderAuthScreen(state) {
  const isSignup = state.authMode === 'signup';
  return `
    <main class="auth-screen">
      <div class="auth-decoration auth-decoration-one"></div><div class="auth-decoration auth-decoration-two"></div>
      <section class="auth-card">
        <div class="auth-brand"><span class="brand-mark">L</span><div><strong>LinkGarden</strong><small>your link library</small></div></div>
        <p class="eyebrow">A HOME FOR THE LINKS YOU KEEP</p>
        <h1>${isSignup ? 'Plant your first seed.' : 'Welcome back.'}</h1>
        <p class="auth-copy">${isSignup ? 'Create your private library and keep the good things you find.' : 'Your saved knowledge is right where you left it.'}</p>
        ${state.authMessage ? `<div class="inline-message ${state.authMessageType === 'error' ? 'message-error' : 'message-info'}">${escapeHtml(state.authMessage)}</div>` : ''}
        <form id="auth-form" class="auth-form">
          <label class="field-label" for="auth-email">Email address</label>
          <input class="text-input" id="auth-email" name="email" type="email" autocomplete="email" required placeholder="you@example.com" value="${escapeHtml(state.authEmail ?? '')}" />
          <label class="field-label" for="auth-password">Password</label>
          <input class="text-input" id="auth-password" name="password" type="password" autocomplete="${isSignup ? 'new-password' : 'current-password'}" minlength="8" required placeholder="At least 8 characters" />
          <button class="button button-primary auth-submit" type="submit">${isSignup ? 'Create account' : 'Sign in'} <span>→</span></button>
        </form>
        <p class="auth-switch">${isSignup ? 'Already have an account?' : 'New to LinkGarden?'} <button type="button" data-action="toggle-auth-mode">${isSignup ? 'Sign in' : 'Create an account'}</button></p>
        <p class="auth-privacy">Your library is private to your account. Use a unique password.</p>
      </section>
      <p class="auth-footer">Thoughtfully saved. Easily found.</p>
    </main>`;
}

export function renderApp(state) {
  const [heading, subheading] = getViewHeading(state);
  const bookmarks = getVisibleBookmarks(state);
  const syncText = state.syncStatus === 'online'
    ? 'Synced'
    : state.syncStatus === 'connecting'
      ? 'Connecting…'
      : state.syncStatus === 'offline'
        ? (state.cacheAvailable ? 'Offline · read only' : 'Offline · no cache')
        : 'Reconnecting…';

  const trashedFolders = state.view.type === 'trash'
    ? state.library.folders.filter((folder) => Boolean(folder.deleted_at))
    : [];
  const bookmarkCards = bookmarks.length
    ? bookmarks.map((bookmark) => renderBookmarkCard(bookmark, state)).join('')
    : '';
  const folderCards = trashedFolders.map((folder) => renderTrashedFolderCard(folder, state.library)).join('');
  const noLibraryAvailable = !state.library.loadedAt && !state.cacheAvailable
    && ['offline', 'connecting', 'reconnecting'].includes(state.syncStatus);
  const noOfflineCopy = noLibraryAvailable && state.syncStatus === 'offline';
  const emptyTitle = noLibraryAvailable
    ? (noOfflineCopy ? 'No offline copy yet' : 'Library not loaded yet')
    : state.search
      ? 'No matches found'
      : state.view.type === 'trash'
        ? 'Trash is empty'
        : state.view.type === 'favorites'
          ? 'No favourites yet'
          : state.view.type === 'inbox'
            ? 'Your Inbox is clear'
            : 'Nothing saved here yet';
  const emptyDescription = noLibraryAvailable
    ? (noOfflineCopy
      ? 'Reconnect to load your cloud library. This browser does not have a cached copy yet.'
      : 'LinkGarden has not completed its first sync. Check the connection and retry; your bookmarks have not been deleted.')
    : state.search
      ? 'Try a different search term.'
      : state.view.type === 'trash'
        ? 'Deleted bookmarks and folders will appear here. You can restore them whenever you need.'
        : state.view.type === 'inbox'
          ? 'New bookmarks without a folder will land here.'
          : 'Save a useful link and give it a home in your library.';
  const emptyState = !bookmarks.length && !trashedFolders.length
    ? `<div class="empty-state"><div class="empty-illustration">${noOfflineCopy ? '⌁' : state.view.type === 'trash' ? '⌫' : state.view.type === 'favorites' ? '☆' : '↗'}</div><h3>${emptyTitle}</h3><p>${emptyDescription}</p>${noLibraryAvailable ? '<button class="button button-primary" data-action="retry-sync">Retry connection</button>' : state.view.type !== 'trash' && state.syncStatus !== 'offline' ? '<button class="button button-primary" data-action="add-bookmark">Save your first link</button>' : ''}</div>`
    : '';
  const trashSectionHeading = state.view.type === 'trash' && trashedFolders.length
    ? `<div class="trash-section-heading">Deleted folders <span>${trashedFolders.length}</span></div>`
    : '';
  const resultCount = state.view.type === 'trash' ? bookmarks.length + trashedFolders.length : bookmarks.length;
  const resultLabel = state.view.type === 'trash'
    ? (resultCount === 1 ? 'item' : 'items')
    : (resultCount === 1 ? 'bookmark' : 'bookmarks');

  return `
    <div class="app-shell">
      ${renderSidebar(state)}
      <div class="workspace">
        <header class="topbar">
          <div class="mobile-brand"><button class="mobile-menu-button" data-action="toggle-sidebar" aria-label="Open navigation">☰</button><span class="brand-mark">L</span><strong>LinkGarden</strong></div>
          <div class="search-box"><span>${icon('search')}</span><input id="search-input" type="search" value="${escapeHtml(state.search)}" placeholder="Search your library…" aria-label="Search bookmarks" /><kbd>⌕</kbd></div>
          <div class="topbar-actions"><span class="sync-indicator ${state.syncStatus}"><span class="sync-dot"></span>${syncText}</span><button class="button button-primary add-button" data-action="add-bookmark"><span>+</span> Save link</button><button class="button button-secondary mobile-folder-button" data-action="add-folder">+ Folder</button></div>
        </header>

        <main class="content-area">
          <div class="page-heading">
            <div><p class="eyebrow">YOUR PERSONAL LIBRARY</p><h1>${escapeHtml(heading)}</h1><p class="page-subtitle">${escapeHtml(subheading)}</p></div>
            <div class="heading-actions">
              <button class="button button-secondary" data-action="import">Import</button>
              <div class="export-menu"><button class="button button-secondary" data-action="export-menu">Export ▾</button><div class="export-menu-items ${state.exportMenuOpen ? 'open' : ''}"><button data-action="export-json">LinkGarden JSON</button><button data-action="export-html">Bookmark HTML</button></div></div>
              <input id="import-file" type="file" accept=".json,.csv,.html,.htm,application/json,text/csv,text/html" hidden />
            </div>
          </div>

          <div class="list-toolbar"><div class="result-count"><strong>${resultCount}</strong> ${resultLabel}${state.search ? ' matching your search' : ''}</div><label class="sort-control"><span>Sort</span><select id="sort-select" aria-label="Sort bookmarks"><option value="newest" ${state.sort === 'newest' ? 'selected' : ''}>Recently added</option><option value="updated" ${state.sort === 'updated' ? 'selected' : ''}>Recently updated</option><option value="oldest" ${state.sort === 'oldest' ? 'selected' : ''}>Oldest first</option><option value="title" ${state.sort === 'title' ? 'selected' : ''}>Title A–Z</option></select></label></div>

          <section class="bookmark-grid" aria-live="polite">${trashSectionHeading}${folderCards}${bookmarkCards}${emptyState}</section>
          <footer class="content-footer"><span>LinkGarden · Phase 1</span><span>${state.syncStatus === 'offline' ? (state.cacheAvailable ? 'Your cached library is available. Editing is paused until you reconnect.' : 'Reconnect to load your library. No local snapshot is available yet.') : 'Your library syncs across connected devices.'}</span></footer>
        </main>
      </div>
      ${state.mobileNavOpen ? '<button class="mobile-sidebar-backdrop" data-action="close-sidebar" aria-label="Close navigation"></button>' : ''}
      ${renderModal(state)}
      ${renderToast(state.toast)}
    </div>`;
}
