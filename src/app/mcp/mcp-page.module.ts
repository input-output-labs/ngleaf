import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Routes } from '@angular/router';
import { LayoutModule } from '../../components/layout/layout.module';
import { McpPageComponent } from './mcp-page.component';

const routes: Routes = [
  {
    path: '',
    component: McpPageComponent,
  },
];

@NgModule({
  imports: [
    RouterModule.forChild(routes),
    CommonModule,
    FormsModule,
    LayoutModule,
  ],
  declarations: [McpPageComponent],
})
export class McpPageModule {}
