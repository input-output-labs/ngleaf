import { Inject, Injectable } from "@angular/core";
import { Observable } from "rxjs";
import { LeafAuthHttpClient } from "../auth-http-client/leaf-auth-http-client.service";
import {
  LeafApiClientConfig,
  LeafApiClientConfigServiceToken,
} from "../api-client-config.module";
import { LeafNotificationModel } from "../../models/notifications.model";
import { LeafPage, leafAllPages, leafPageItems } from "../../models/leaf-page.model";

@Injectable()
export class NotificationApiClientService {
  public constructor(
    @Inject(LeafApiClientConfigServiceToken) public config: LeafApiClientConfig,
    public authHttp: LeafAuthHttpClient
  ) {}

  public fetchMyNotifications(): Observable<LeafNotificationModel[]> {
    return leafAllPages((limit, offset) => this.authHttp.get<LeafPage<LeafNotificationModel>>(
      this.config.serverUrl + `/notifications/mine?limit=${limit}&offset=${offset}`
    ));
  }

  public setNotificationsAsSeen(notifications: LeafNotificationModel[]): Observable<LeafNotificationModel[]> {
    return leafPageItems(this.authHttp.post<LeafPage<LeafNotificationModel>>(
      this.config.serverUrl + "/notifications/seen",
      notifications.map(notification => notification.id)
    ));
  }
}
