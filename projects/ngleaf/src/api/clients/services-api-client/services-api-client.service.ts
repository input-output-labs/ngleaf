import { Inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { LeafAuthHttpClient } from '../auth-http-client/leaf-auth-http-client.service';
import { LeafApiClientConfig, LeafApiClientConfigServiceToken } from '../api-client-config.module';
import { LeafService, PlanAttachment } from '../../models/services';
import { LeafPage, leafAllPages } from '../../models/leaf-page.model';

@Injectable()
export class ServicesApiClientService {
  public constructor(
    @Inject(LeafApiClientConfigServiceToken) public config: LeafApiClientConfig,
    public authHttp: LeafAuthHttpClient
  ) {}

  /**
   * Create a new service
   */
  public createService(service: LeafService): Observable<LeafService> {
    console.log('createService', service);
    return this.authHttp.post<LeafService>(this.config.serverUrl + '/payment/services', service);
  }

  /**
   * Get a service by ID
   */
  public getServiceById(id: string): Observable<LeafService> {
    return this.authHttp.get<LeafService>(`${this.config.serverUrl}/payment/services/${id}`);
  }

  /**
   * Update a service
   */
  public updateService(id: string, service: LeafService): Observable<LeafService> {
    return this.authHttp.patch<LeafService>(`${this.config.serverUrl}/payment/services/${id}`, service);
  }

  /**
   * Delete a service
   */
  public deleteService(id: string): Observable<void> {
    return this.authHttp.delete<void>(`${this.config.serverUrl}/payment/services/${id}`);
  }

  /**
   * Get all services for a specific organization
   */
  public getServicesByOrganization(organizationId: string): Observable<LeafService[]> {
    return this.servicesPage(`/payment/services/organization/${organizationId}`);
  }

  public getServicesByAccount(accountId: string): Observable<LeafService[]> {
    return this.servicesPage(`/payment/services/account/${accountId}`);
  }

  public getMyOrganizationServices(): Observable<LeafService[]> {
    return this.servicesPage('/payment/services/my-organization');
  }

  public getMyAccountServices(): Observable<LeafService[]> {
    return this.servicesPage('/payment/services/my-account');
  }

  public searchServices(key: string, attachmentType: PlanAttachment, attachedTo: string): Observable<LeafService[]> {
    const params = new URLSearchParams();
    params.set('key', key);
    params.set('attachmentType', attachmentType.toString());
    params.set('attachedTo', attachedTo);
    return this.servicesPage(`/payment/services/search?${params.toString()}`);
  }

  public getAllServices(): Observable<LeafService[]> {
    return this.servicesPage('/payment/services');
  }

  public fetchAvailableServices(): Observable<LeafService[]> {
    return this.servicesPage('/payment/services/options');
  }

  private servicesPage(path: string): Observable<LeafService[]> {
    const separator = path.includes('?') ? '&' : '?';
    return leafAllPages((limit, offset) => this.authHttp.get<LeafPage<LeafService>>(
      `${this.config.serverUrl}${path}${separator}limit=${limit}&offset=${offset}`
    ));
  }
}
