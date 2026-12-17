import { EMPTY, Observable, expand, map, reduce } from 'rxjs';

export interface LeafPagination {
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface LeafPage<T> {
  items: T[];
  pagination: LeafPagination;
}

export function leafPageItems<T>(page$: Observable<LeafPage<T>>): Observable<T[]> {
  return page$.pipe(map(page => page?.items ?? []));
}

export function leafAllPages<T>(
  fetchPage: (limit: number, offset: number) => Observable<LeafPage<T>>,
  pageSize = 100,
): Observable<T[]> {
  return fetchPage(pageSize, 0).pipe(
    expand(page => page?.pagination?.hasMore
      ? fetchPage(pageSize, (page.pagination?.offset ?? 0) + (page.items?.length ?? 0))
      : EMPTY),
    reduce((all, page) => all.concat(page?.items ?? []), [] as T[]),
  );
}
