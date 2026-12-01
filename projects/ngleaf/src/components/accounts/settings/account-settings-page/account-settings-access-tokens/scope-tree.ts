export interface ScopeTreeNode {
  name: string;
  path: string;
  scopes: string[];
  children: ScopeTreeNode[];
}

export function buildScopeTree(scopes: string[]): ScopeTreeNode[] {
  const root: ScopeTreeNode = { name: '', path: '', scopes: [], children: [] };
  const known = new Set(scopes || []);

  for (const scope of [...known].sort()) {
    let current = root;
    let path = '';
    for (const part of scope.split(':').filter(part => part.length > 0)) {
      path = path ? `${path}:${part}` : part;
      let child = current.children.find(candidate => candidate.name === part);
      if (!child) {
        child = { name: part, path, scopes: [], children: [] };
        current.children.push(child);
      }
      current = child;
    }
  }

  const collect = (node: ScopeTreeNode): string[] => {
    const covered: string[] = [];
    for (const child of node.children) {
      covered.push(...collect(child));
    }
    if (known.has(node.path)) {
      covered.unshift(node.path);
    }
    node.scopes = covered;
    return covered;
  };
  root.children.forEach(collect);
  return root.children;
}
