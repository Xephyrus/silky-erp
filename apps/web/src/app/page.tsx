import { Button } from '@silky/ui';
import Link from 'next/link';

export default function HomePage() {
  return (
    <div className="page">
      <h1>Silky ERP</h1>
      <p>
        基于 Ever Gauzy 架构思想的全新实现：共享 schema 多租户、NestJS API、React
        管理端。首期模块：组织权限、库存、采购、销售。
      </p>
      <div className="panel" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
        <Link href="/organization">
          <Button>组织权限</Button>
        </Link>
        <Link href="/inventory">
          <Button variant="secondary">库存</Button>
        </Link>
        <Link href="/purchase">
          <Button variant="secondary">采购</Button>
        </Link>
        <Link href="/sales">
          <Button variant="secondary">销售</Button>
        </Link>
      </div>
    </div>
  );
}
