import { Component, EventEmitter, Input, OnInit, Output, ViewChild } from '@angular/core';
import { LeafAccountModel, LeafOrganization, OrganizationsApiClientService } from '../../../api';
import { combineLatest, map, Observable, of, shareReplay, startWith, switchMap } from 'rxjs';
import { Store, select } from '@ngrx/store';
import { listMyOrganizations, selectCurrentOrganization, selectMyOrganizationsData, setCurrentOrganizationId, upsertMyOrganization } from '../../../store/core/organizations';
import { selectCurrentAccountData } from '../../../store';
import { FormControl, FormGroup } from '@angular/forms';
import { MatMenu, MatMenuTrigger } from '@angular/material/menu';

@Component({
  standalone: false,
  selector: 'leaf-organization-selector',
  templateUrl: './organization-selector.component.html',
  styleUrls: ['./organization-selector.component.scss']
})
export class OrganizationSelectorComponent implements OnInit {
  @Input()
  public hideWhenNotLoggedIn: boolean = false;

  @Input()
  public menuXPosition: string = "before";

  @Input()
  public menuYPosition: string = "above";

  @Input()
  public reduced: boolean = true;

  @Input()
  public design: 'widget' | 'cards' = 'widget';

  @Input()
  public fetchOnInit: boolean = false;

  @Input()
  public adminCompleteMode: "always" | "search" | "never" = "search";

  @Output()
  public onSelect: EventEmitter<LeafOrganization> = new EventEmitter<LeafOrganization>();
  
  @ViewChild('menuTrigger')
  public menuTrigger!: MatMenuTrigger;

  public currentAccount$: Observable<LeafAccountModel>;
  public organizations$: Observable<LeafOrganization[]>;
  public filteredOrganizations$: Observable<LeafOrganization[]>;
  public adminOnlyOrganizations$: Observable<LeafOrganization[]>;
  public displayedOrganizations$: Observable<{ organization: LeafOrganization; member: boolean }[]>;
  public currentOrganization$: Observable<LeafOrganization>;
  public searchField: FormControl = new FormControl('');

  constructor(private store: Store, private organizationsApiClient: OrganizationsApiClientService) {
    this.organizations$ = this.store.pipe(
      select(selectMyOrganizationsData)
    );
    this.filteredOrganizations$ = combineLatest([
      this.organizations$,
      this.searchField.valueChanges.pipe(startWith(''))
    ]).pipe(
      map(([organizations, search]) =>
        (organizations ?? []).filter(
          organization => organization.name.toLowerCase().includes(search.toLowerCase())
        ).sort((a, b) => a.name.localeCompare(b.name))
      )
    );
    this.currentOrganization$ = this.store.pipe(
      select(selectCurrentOrganization)
    );
    this.currentAccount$ = this.store.select(selectCurrentAccountData);

    const adminOrganizations$ = combineLatest([
      this.currentAccount$,
      this.searchField.valueChanges.pipe(startWith(''))
    ]).pipe(
      switchMap(([account, search]) => {
        if (account?.admin) {
          const searched = search.trim() !== '';
          if (this.adminCompleteMode === "always" || (this.adminCompleteMode === "search" && searched)) {
            return this.organizationsApiClient.listAllOrganizations({ nameFilter: search ?? '', limit: 15 });
          }
        }
        return of([]);
      })
    );
    this.adminOnlyOrganizations$ = combineLatest([
      adminOrganizations$,
      this.organizations$
    ]).pipe(
      map(([adminOrganizations, personalOrganizations]) => {
        const personalIds = new Set((personalOrganizations ?? []).map(organization => organization.id));
        return (adminOrganizations ?? []).filter(organization => !personalIds.has(organization.id));
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );
    this.displayedOrganizations$ = combineLatest([
      this.filteredOrganizations$,
      this.adminOnlyOrganizations$,
    ]).pipe(
      map(([personalOrganizations, adminOrganizations]) => [
        ...(personalOrganizations ?? []).map(organization => ({ organization, member: true })),
        ...(adminOrganizations ?? []).map(organization => ({ organization, member: false })),
      ].sort((a, b) => a.organization.name.localeCompare(b.organization.name)))
    );
  }

  ngOnInit(): void {
    if (this.fetchOnInit) {
      this.store.dispatch(listMyOrganizations());
    }
  }

  public selectOrganization(organization) {
    this.store.dispatch(upsertMyOrganization({ organizations: [organization] }));
    this.store.dispatch(setCurrentOrganizationId({ selectedOrganizationId: organization.id }));
    if (this.menuTrigger) {
      this.menuTrigger.closeMenu();
    }
    this.onSelect.emit(organization);
  }

  public getProfileShortname(organization: LeafOrganization) {
    const name = organization.name;
    const nameParts = name.trim().split(" ");
    if (nameParts.length >= 2) {
      return nameParts[0].charAt(0) + nameParts[1].charAt(0);
    } else if (nameParts.length === 1) {
      if (nameParts[0].length >= 2) {
        return nameParts[0].charAt(0) + nameParts[0].charAt(1);
      }
      return nameParts[0].charAt(0) + nameParts[0].charAt(0);
    } else {
      return "xx";
    }
  }

}
