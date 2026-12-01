import { UntypedFormGroup, UntypedFormBuilder, Validators } from '@angular/forms';
import { Component, Input } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Store } from '@ngrx/store';
import { Observable } from 'rxjs';

import { LeafSessionService } from '../../../../../services/index';
import { LeafAccountModel } from '../../../../../api/models/index';
import { selectCurrentAccountData } from '../../../../../store/core/session/session.selectors';
import { ScopeSelectionDialogComponent } from './scope-selection-dialog.component';
import { ScopeTreeNode, buildScopeTree } from './scope-tree';

@Component({
  standalone: false,
  selector: 'leaf-account-settings-access-tokens',
  templateUrl: './account-settings-access-tokens.component.html',
  styleUrls: ['./account-settings-access-tokens.component.scss']
})
export class AccountSettingsAccessTokensComponent {
  @Input()
  public showHeader = true;

  public displayedColumns: string[] = ['name', 'creation', 'expiration', 'scopes', 'action'];
  public privateTokenCreationForm: UntypedFormGroup;

  public currentAccount$: Observable<LeafAccountModel>;
  public scopeTree: ScopeTreeNode[] = [];

  public createdToken: string = null;
  private scopeDialogOpen = false;

  constructor(
    private store: Store,
    public formBuilder: UntypedFormBuilder,
    private sessionService: LeafSessionService,
    private dialog: MatDialog
  ) {
    this.currentAccount$ = this.store.select(selectCurrentAccountData);
    this.sessionService.listAccessTokenScopes().subscribe(scopes => {
      this.scopeTree = buildScopeTree(scopes || []);
    });
    this.privateTokenCreationForm = this.formBuilder.group({
      name: ['', Validators.required],
      expiration: [''],
      scopes: [[], Validators.required],
    });
  }

  public scopeBadges(scopes: string[]): string[] {
    if (!scopes?.length || scopes.length > 2) {
      return scopes?.length ? [scopes[0]] : [];
    }
    return scopes;
  }

  public extraScopeCount(scopes: string[]): number {
    return scopes?.length > 2 ? scopes.length - 1 : 0;
  }

  public scopesTooltip(scopes: string[]): string {
    return (scopes || []).join(', ');
  }

  public get selectedScopes(): string[] {
    return this.privateTokenCreationForm.get('scopes').value || [];
  }

  public openScopeDialog() {
    if (this.scopeDialogOpen) {
      return;
    }
    this.scopeDialogOpen = true;
    this.dialog.open(ScopeSelectionDialogComponent, {
      width: '480px',
      data: {
        tree: this.scopeTree,
        selected: this.selectedScopes,
      },
    }).afterClosed().subscribe((scopes: string[] | undefined) => {
      this.scopeDialogOpen = false;
      if (scopes) {
        this.privateTokenCreationForm.get('scopes').setValue(scopes);
        this.privateTokenCreationForm.get('scopes').markAsDirty();
      }
    });
  }

  public addPrivateToken() {
    if (this.privateTokenCreationForm.valid) {
      const { name, expiration, scopes } = this.privateTokenCreationForm.getRawValue();
      this.sessionService.addPrivateToken(name, expiration, scopes).then(token => this.createdToken = token);
    }
  }

  public revokePrivateToken(name) {
    this.sessionService.revokePrivateToken(name);
  }
}
