import { Component, DestroyRef, Inject, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpParams } from '@angular/common/http';
import {
  LeafApiClientConfig,
  LeafApiClientConfigServiceToken,
  LeafAuthHttpClient,
} from '@input-output-labs/ngleaf';

export interface McpEntry {
  name: string;
  description: string;
  method: string;
  path: string;
  scope?: string;
  requestSchema?: unknown;
  responseSchema?: unknown;
}

export interface McpCatalog {
  tools: McpEntry[];
  resources: McpEntry[];
}

@Component({
  standalone: false,
  selector: 'app-mcp-page',
  templateUrl: './mcp-page.component.html',
  styleUrls: ['./mcp-page.component.scss'],
})
export class McpPageComponent implements OnInit {
  apiKey = '';
  catalog: McpCatalog = { tools: [], resources: [] };
  error = '';
  loading = false;

  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private readonly http: LeafAuthHttpClient,
    @Inject(LeafApiClientConfigServiceToken) private readonly config: LeafApiClientConfig,
  ) {}

  ngOnInit(): void {
    this.load();
  }

  schema(value: unknown): string {
    return JSON.stringify(value ?? {}, null, 2);
  }

  load(): void {
    this.loading = true;
    this.error = '';
    const key = this.apiKey.trim();
    const params = key ? new HttpParams().set('apiKey', key) : new HttpParams();
    this.http
      .get<McpCatalog>(`${this.config.serverUrl}/mcp`, { params })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (catalog) => {
          this.catalog = {
            tools: catalog?.tools ?? [],
            resources: catalog?.resources ?? [],
          };
          this.loading = false;
        },
        error: (err) => {
          this.catalog = { tools: [], resources: [] };
          this.error = err?.error?.detail || 'Impossible de charger le catalogue MCP';
          this.loading = false;
        },
      });
  }
}
