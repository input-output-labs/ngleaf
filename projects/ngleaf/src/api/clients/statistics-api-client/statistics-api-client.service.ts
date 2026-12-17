import { Inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { LeafAuthHttpClient } from '../auth-http-client/leaf-auth-http-client.service';
import { LeafApiClientConfig, LeafApiClientConfigServiceToken } from '../api-client-config.module';
import { LeafStatistic } from '../../models/leaf-statistic.model';
import { LeafPage, leafAllPages } from '../../models/leaf-page.model';

@Injectable()
export class StatisticsApiClientService {
  public constructor(
    @Inject(LeafApiClientConfigServiceToken) public config: LeafApiClientConfig,
    public authHttp: LeafAuthHttpClient
    ) {}

    public fetchStatistics(): Observable<LeafStatistic[]> {
      return leafAllPages((limit, offset) => this.authHttp.get<LeafPage<LeafStatistic>>(
        this.config.serverUrl + `/statistics?limit=${limit}&offset=${offset}`
      ));
    }
}
