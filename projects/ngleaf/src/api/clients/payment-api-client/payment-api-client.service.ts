import { Inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { LeafAuthHttpClient } from '../auth-http-client/leaf-auth-http-client.service';
import { LeafApiClientConfig, LeafApiClientConfigServiceToken } from '../api-client-config.module';
import { LeafInvoice, LeafPaymentPlan, LeafPaymentPlanFeature, LeafPaymentPlanInfo, PaymentMethodCheckout } from '../../models';
import { LeafPage, leafAllPages } from '../../models/leaf-page.model';

@Injectable()
export class PaymentApiClientService {
  public constructor(
    @Inject(LeafApiClientConfigServiceToken) public config: LeafApiClientConfig,
    public authHttp: LeafAuthHttpClient
    ) {}

    public fetchPlans(): Observable<LeafPaymentPlan[]> {
      return this.pages<LeafPaymentPlan>('/payment/plans');
    }

    public fetchAllPlans(): Observable<LeafPaymentPlan[]> {
      return this.pages<LeafPaymentPlan>('/payment/plans/all');
    }

    public fetchSelectedPaymentPlanInfo(): Observable<LeafPaymentPlanInfo> {
      return this.authHttp.get<LeafPaymentPlanInfo>(this.config.serverUrl + '/payment/plans/selected');
    }

    public fetchSelectedPaymentPlanInfoById(id: string): Observable<LeafPaymentPlanInfo> {
      return this.authHttp.get<LeafPaymentPlanInfo>(`${this.config.serverUrl}/payment/plans/selected/${id}`);
    }

    public selectPaymentPlan(plan: LeafPaymentPlan): Observable<LeafPaymentPlan> {
      return this.authHttp.post<LeafPaymentPlan>(this.config.serverUrl + '/payment/plans/selected', plan);
    }

    public performPlanCheckout(): Observable<PaymentMethodCheckout> {
      return this.authHttp.post<PaymentMethodCheckout>(this.config.serverUrl + '/payment/plans/paymentmethod', {});
    }

    public performCustomerDefaultPaymentCardCheckout(): Observable<PaymentMethodCheckout> {
      return this.authHttp.post<PaymentMethodCheckout>(this.config.serverUrl + '/payment/customer/paymentmethod', {});
    }

    public fetchInvoices(invoicesType: string): Observable<LeafInvoice[]> {
      return this.pages<LeafInvoice>(`/payment/invoices?type=${invoicesType}`);
    }

    public tierPlanSelection(organizationId: string, planName: string): Observable<LeafPaymentPlan> {
      return this.authHttp.post<LeafPaymentPlan>(this.config.serverUrl + '/payment/plans/tier-selection', {
        organizationId,
        planName
      });
    }

    public updateSelectedPlanFeatures(organizationId: string, features: LeafPaymentPlanFeature[]): Observable<LeafPaymentPlan> {
      return this.authHttp.post<LeafPaymentPlan>(`${this.config.serverUrl}/payment/plans/selected/${organizationId}/features`, features);
    }

    private pages<T>(path: string): Observable<T[]> {
      const separator = path.includes('?') ? '&' : '?';
      return leafAllPages((limit, offset) => this.authHttp.get<LeafPage<T>>(
        `${this.config.serverUrl}${path}${separator}limit=${limit}&offset=${offset}`
      ));
    }
}
