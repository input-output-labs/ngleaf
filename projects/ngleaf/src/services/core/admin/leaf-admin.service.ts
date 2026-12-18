import { Injectable, Inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { Observable } from 'rxjs';

import { AccountSearchCriteria, AccountSearchResponse, LeafAccountModel, LeafAuthorizedEmailModel } from '../../../api/models/index';
import { LeafAuthHttpClient } from '../../../api/clients/index';
import { LeafConfigServiceToken } from '../../leaf-config.module';
import { setAdministrators, setAuthorizedEmails, setUsers } from '../../../store/core/administration/administration.actions';
import { LeafPage, leafAllPages } from '../../../api/models/leaf-page.model';

@Injectable()
export class LeafAdminService {

  constructor(
    private store: Store,
    @Inject(LeafConfigServiceToken) private config,
    public authHttp: LeafAuthHttpClient
  ) {}

  public fetchAuthorizedEmail() {
    leafAllPages((limit, offset) => this.authHttp.get<LeafPage<LeafAuthorizedEmailModel>>(
      this.config.serverUrl + `/admin/authorizedemails?limit=${limit}&offset=${offset}`
    )).subscribe((emails: LeafAuthorizedEmailModel[]) => {
      this.store.dispatch(setAuthorizedEmails({authorizedEmails: emails}));
    });
  }

  public addAuthorizedEmail(emails: string[]) {
    this.authHttp
      .post<LeafAuthorizedEmailModel>(this.config.serverUrl + '/admin/authorizedemails', emails)
      .subscribe(() => this.fetchAuthorizedEmail());
  }

  public removeAuthorizedEmail(emails: string[]) {
    this.authHttp
      .post<LeafAccountModel>(this.config.serverUrl + '/admin/authorizedemails/remove', emails)
      .subscribe(() => this.fetchAuthorizedEmail());
  }

  public fetchAdmins() {
    leafAllPages((limit, offset) => this.authHttp.get<LeafPage<string>>(
      this.config.serverUrl + `/admin/admins?limit=${limit}&offset=${offset}`
    )).subscribe((administrators: string[]) => {
      this.store.dispatch(setAdministrators({administrators}));
    });
  }

  public fetchUsers() {
    leafAllPages((limit, offset) => this.authHttp.get<LeafPage<LeafAccountModel>>(
      this.config.serverUrl + `/account/all?limit=${limit}&offset=${offset}`
    )).subscribe((users: LeafAccountModel[]) => {
      this.store.dispatch(setUsers({users}));
    });
  }

  public searchUsers(criteria: AccountSearchCriteria): Observable<AccountSearchResponse> {
    return this.authHttp.post<AccountSearchResponse>(
      this.config.serverUrl + '/account/search',
      criteria
    );
  }

  public deleteAccount(id: any): Observable<void> {
    return this.authHttp.delete<void>(this.config.serverUrl + '/account/' + id);
  }

  public addAdmin(newAdminId: string) {
    this.authHttp
      .post<LeafAccountModel>(this.config.serverUrl + '/admin/admins', newAdminId)
      .subscribe(() => this.fetchAdmins());
  }

  public removeAdmin(email: string) {
    this.authHttp
      .delete<LeafAccountModel>(this.config.serverUrl + '/admin/admins/' + email)
      .subscribe(() => this.fetchAdmins());
  }
}
