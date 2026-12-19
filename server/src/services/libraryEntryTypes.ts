export const LIBRARY_STATUSES = ['want_to_watch', 'watched', 'watching', 'dropped'] as const;
export type LibraryStatus = typeof LIBRARY_STATUSES[number];
