import { Inject, Injectable } from '@angular/core';
import { EMPTY, Observable, expand, reduce } from 'rxjs';
import { OdooContact, OdooOpportunity, OdooProduct } from '../../models/odoo/odoo.models';
import { LeafApiClientConfig, LeafApiClientConfigServiceToken } from '../api-client-config.module';
import { LeafAuthHttpClient } from '../auth-http-client/leaf-auth-http-client.service';
import { LeafPage, leafPageItems } from '../../models/leaf-page.model';

const DEFAULT_OPPORTUNITY_PAGE_SIZE = 100;

@Injectable()
export class OdooApiClientService {

  public constructor(
    @Inject(LeafApiClientConfigServiceToken) public config: LeafApiClientConfig,
    public http: LeafAuthHttpClient,
  ) {}

  public listContacts(limit?: number, query?: string): Observable<OdooContact[]> {
    const params = new URLSearchParams();
    if (limit != null) {
      params.set('limit', String(limit));
    }
    const trimmedQuery = query?.trim();
    if (trimmedQuery) {
      params.set('q', trimmedQuery);
    }
    const queryString = params.toString();
    return leafPageItems(this.http.get<LeafPage<OdooContact>>(
      this.config.serverUrl + '/odoo/contacts' + (queryString ? `?${queryString}` : ''),
    ));
  }

  public getContact(contactId: string): Observable<OdooContact> {
    return this.http.get<OdooContact>(
      this.config.serverUrl + '/odoo/contacts/' + encodeURIComponent(contactId),
    );
  }

  public listOpportunities(limit?: number, offset?: number): Observable<OdooOpportunity[]> {
    return leafPageItems(this.opportunitiesPage(limit, offset));
  }

  public listProducts(limit?: number): Observable<OdooProduct[]> {
    const query = limit != null ? `?limit=${limit}` : '';
    return leafPageItems(this.http.get<LeafPage<OdooProduct>>(
      this.config.serverUrl + '/odoo/products' + query,
    ));
  }

  public listAllOpportunities(pageSize = DEFAULT_OPPORTUNITY_PAGE_SIZE): Observable<OdooOpportunity[]> {
    return this.opportunitiesPage(pageSize, 0).pipe(
      expand(page => page?.pagination?.hasMore
        ? this.opportunitiesPage(pageSize, (page.pagination?.offset ?? 0) + (page.items?.length ?? 0))
        : EMPTY),
      reduce((all, page) => all.concat(page?.items ?? []), [] as OdooOpportunity[]),
    );
  }

  private opportunitiesPage(limit?: number, offset?: number): Observable<LeafPage<OdooOpportunity>> {
    const params = new URLSearchParams();
    if (limit != null) {
      params.set('limit', String(limit));
    }
    if (offset != null) {
      params.set('offset', String(offset));
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    return this.http.get<LeafPage<OdooOpportunity>>(this.config.serverUrl + '/odoo/opportunities' + query);
  }
}
