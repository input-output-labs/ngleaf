import { LeafAccountModel } from './leaf-account.model';
import { LeafPage } from './leaf-page.model';

export type AccountSearchOrder = 'FIRST_REGISTERED' | 'LAST_REGISTERED' | 'EMAIL' | 'ADMIN';

export interface AccountSearchCriteria {
  email?: string;
  orderBy?: AccountSearchOrder;
  limit?: number;
  offset?: number;
}

export type AccountSearchResponse = LeafPage<LeafAccountModel>;
