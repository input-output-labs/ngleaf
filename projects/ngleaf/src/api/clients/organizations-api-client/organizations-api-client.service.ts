import { Inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { HttpParams } from '@angular/common/http';
import { LeafAuthHttpClient } from '../auth-http-client/leaf-auth-http-client.service';
import { LeafApiClientConfig, LeafApiClientConfigServiceToken } from '../api-client-config.module';
import { LeafOrganization, OrganizationInvitationData, OrganizationRole, OrganizationCandidatureData, OrganizationSearchCriteria, OrganizationSearchResponse } from '../../models/organizations';
import { LeafAccountModel, LeafAccountProfile } from '../../models/leaf-account.model';
import { LeafPage, leafAllPages, leafPageItems } from '../../models/leaf-page.model';

@Injectable()
export class OrganizationsApiClientService {
  public constructor(
    @Inject(LeafApiClientConfigServiceToken) public config: LeafApiClientConfig,
    public authHttp: LeafAuthHttpClient
    ) {}

    public listAllOrganizations(options?: { nameFilter?: string; limit?: number }): Observable<LeafOrganization[]> {
      const fetchPage = (limit: number, offset: number) => {
        let params = new HttpParams().set('limit', String(limit)).set('offset', String(offset));
        if (options?.nameFilter) {
          params = params.set('nameFilter', options.nameFilter);
        }
        return this.authHttp.get<LeafPage<LeafOrganization>>(`${this.config.serverUrl}/organizations`, { params });
      };
      if (options?.limit != null) {
        return leafPageItems(fetchPage(options.limit, 0));
      }
      return leafAllPages(fetchPage);
    }

    public searchOrganizations(criteria: OrganizationSearchCriteria): Observable<OrganizationSearchResponse> {
      return this.authHttp.post<OrganizationSearchResponse>(
        `${this.config.serverUrl}/organizations/search`,
        criteria
      );
    }

    public listMyOrganizations(): Observable<LeafOrganization[]> {
      return leafAllPages((limit, offset) => this.authHttp.get<LeafPage<LeafOrganization>>(
        `${this.config.serverUrl}/organizations/mine`,
        { params: new HttpParams().set('limit', String(limit)).set('offset', String(offset)) }
      ));
    }

    public getOrganizationById(id: string): Observable<LeafOrganization> {
      return this.authHttp.get<LeafOrganization>(`${this.config.serverUrl}/organizations/${id}`);
    }

    public listOrganizationUsersById(id: string): Observable<LeafAccountModel[]> {
      return leafAllPages((limit, offset) => this.authHttp.get<LeafPage<LeafAccountModel>>(
        `${this.config.serverUrl}/organizations/${id}/members`,
        { params: new HttpParams().set('limit', String(limit)).set('offset', String(offset)) }
      ));
    }

    public createOrganization(organization: LeafOrganization): Observable<LeafOrganization> {
      return this.authHttp.post<LeafOrganization>(`${this.config.serverUrl}/organizations`, organization);
    }

    public updateOrganizationProfile(organizationId: string, profile: LeafAccountProfile) {
      return this.authHttp.post<LeafOrganization>(`${this.config.serverUrl}/organizations/${organizationId}/profile`, profile);
    }

    public addUsersToOrganization(id: string, accountIds: string[]): Observable<void> {
      return this.authHttp.post<void>(`${this.config.serverUrl}/organizations/${id}/members`, {accountIds});
    }

    public removeUserFromOrganization(accountId: string): Observable<void> {
      return this.authHttp.delete<void>(`${this.config.serverUrl}/organizations/selected/members/${accountId}`);
    }

    public setUserRole(accountId: string, role: string): Observable<LeafOrganization> {
      return this.authHttp.patch<LeafOrganization>(`${this.config.serverUrl}/organizations/selected/members/${accountId}/role`, {role});
    }

    public inviteUserToOrganization(email: string): Observable<LeafOrganization> {
      return this.authHttp.post<LeafOrganization>(`${this.config.serverUrl}/organizations/selected/invitations`, {email});
    }

    public getInvitationData(organizationId: string, email: string): Observable<OrganizationInvitationData> {
      return this.authHttp.get<OrganizationInvitationData>(`${this.config.serverUrl}/organizations/${organizationId}/invitations/${email}`);
    }

    public acceptInvitation(organizationId: string, email: string): Observable<void> {
      return this.authHttp.post<void>(`${this.config.serverUrl}/organizations/${organizationId}/invitations/${email}/accept`, {});
    }

    public cancelInvitation(email: string): Observable<void> {
      return this.authHttp.post<void>(`${this.config.serverUrl}/organizations/selected/invitations/${email}/cancel`, {});
    }

    public declineInvitation(organizationId: string, email: string): Observable<void> {
      return this.authHttp.post<void>(`${this.config.serverUrl}/organizations/${organizationId}/invitations/${email}/decline`, {});
    }

    public createRole(name: string): Observable<LeafOrganization> {
      return this.authHttp.post<LeafOrganization>(`${this.config.serverUrl}/organizations/selected/policies/roles`, {name});
    }

    public updateRole(roleName: string, role: OrganizationRole): Observable<LeafOrganization> {
      return this.authHttp.patch<LeafOrganization>(`${this.config.serverUrl}/organizations/selected/policies/roles/${roleName}`, role);
    }

    public deleteRole(role: OrganizationRole): Observable<void> {
      return this.authHttp.delete<void>(`${this.config.serverUrl}/organizations/selected/policies/roles/${role.name}`);
    }

    public updateGenericData(targetId: string, genericData: { [key: string]: string }): Observable<LeafAccountModel> {
      return this.authHttp.post<LeafAccountModel>(
        this.config.serverUrl + "/organizations/" + targetId + "/genericData",
        genericData
      );
    }

    // Candidature Management Endpoints
    public enableCandidatureManagement(enable: boolean): Observable<LeafOrganization> {
      return this.authHttp.post<LeafOrganization>(`${this.config.serverUrl}/organizations/selected/candidature-management/enable`, enable);
    }

    public candidateToOrganization(organizationId: string, role: string): Observable<void> {
      return this.authHttp.post<void>(`${this.config.serverUrl}/organizations/${organizationId}/candidature-management/candidate`, role);
    }

    public acceptCandidature(email: string): Observable<void> {
      return this.authHttp.post<void>(`${this.config.serverUrl}/organizations/selected/candidature-management/candidatures/${email}/accept`, {});
    }

    public declineCandidature(email: string): Observable<void> {
      return this.authHttp.post<void>(`${this.config.serverUrl}/organizations/selected/candidature-management/candidatures/${email}/decline`, {});
    }

  public getCandidatureData(organizationId: string, role: string): Observable<OrganizationCandidatureData> {
    return this.authHttp.get<OrganizationCandidatureData>(`${this.config.serverUrl}/organizations/${organizationId}/candidature-management/${role}`);
  }
}
