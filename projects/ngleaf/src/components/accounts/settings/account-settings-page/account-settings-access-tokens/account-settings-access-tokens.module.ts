import { ClipboardModule } from '@angular/cdk/clipboard';
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { AccountSettingsAccessTokensComponent } from './account-settings-access-tokens.component';
import { MatDividerModule } from '@angular/material/divider';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatTableModule } from '@angular/material/table';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatChipsModule } from '@angular/material/chips';
import { MatDialogModule } from '@angular/material/dialog';

import { LeafSessionModule } from '../../../../../services/index';
import { MatInputModule } from '@angular/material/input';

import { LeafMatFieldModule } from '../../../../../directives/mat-field/leaf-mat-field.module';

@NgModule({
  declarations: [AccountSettingsAccessTokensComponent],
  imports: [
    LeafMatFieldModule,
    /* Code deps */
    CommonModule,
    ReactiveFormsModule,
    /* Material deps */
    MatDividerModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatDatepickerModule,
    MatTableModule,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    MatChipsModule,
    MatDialogModule,
    ClipboardModule,
    /* Leaf deps*/
    LeafSessionModule
  ],
  exports: [AccountSettingsAccessTokensComponent]
})
export class AccountSettingsAccessTokensModule { }
