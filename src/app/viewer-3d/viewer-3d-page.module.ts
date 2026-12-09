import { NgModule } from '@angular/core';
import { CdkAccordionModule } from '@angular/cdk/accordion';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Viewer3dModule } from '@input-output-labs/ngleaf-3d-engine';
import { Viewer3dPageComponent } from './viewer-3d-page.component';

const routes: Routes = [
  {
    path: '',
    component: Viewer3dPageComponent,
  },
];

@NgModule({
  imports: [
    RouterModule.forChild(routes),
    CdkAccordionModule,
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    Viewer3dModule,
  ],
  declarations: [Viewer3dPageComponent],
})
export class Viewer3dPageModule {}
