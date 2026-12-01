import { CommonModule } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatTreeModule } from '@angular/material/tree';

import { ScopeTreeNode } from './scope-tree';

export interface ScopeSelectionDialogData {
  tree: ScopeTreeNode[];
  selected: string[];
}

@Component({
  selector: 'leaf-scope-selection-dialog',
  templateUrl: './scope-selection-dialog.component.html',
  styleUrls: ['./scope-selection-dialog.component.scss'],
  imports: [
    CommonModule,
    MatDialogModule,
    MatButtonModule,
    MatCheckboxModule,
    MatIconModule,
    MatTreeModule,
  ],
})
export class ScopeSelectionDialogComponent {
  public selected: string[];

  public readonly scopeChildren = (node: ScopeTreeNode) => node.children;
  public readonly trackScopeNode = (_index: number, node: ScopeTreeNode) => node.path;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: ScopeSelectionDialogData,
    public dialogRef: MatDialogRef<ScopeSelectionDialogComponent, string[]>
  ) {
    this.selected = [...(data.selected || [])];
  }

  public isScopeNodeChecked(node: ScopeTreeNode): boolean {
    const selected = new Set(this.selected);
    return node.scopes.length > 0 && node.scopes.every(scope => selected.has(scope));
  }

  public isScopeNodeIndeterminate(node: ScopeTreeNode): boolean {
    const selected = new Set(this.selected);
    const selectedCount = node.scopes.filter(scope => selected.has(scope)).length;
    return selectedCount > 0 && selectedCount < node.scopes.length;
  }

  public toggleScopeNode(node: ScopeTreeNode, checked: boolean) {
    const selected = new Set(this.selected);
    for (const scope of node.scopes) {
      if (checked) {
        selected.add(scope);
      } else {
        selected.delete(scope);
      }
    }
    this.selected = [...selected].sort();
  }

  public confirm() {
    this.dialogRef.close(this.selected);
  }
}
