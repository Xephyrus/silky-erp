'use client';

import Link from 'next/link';
import { Button } from '@silky/ui';
import { useAuth } from '../../features/auth/auth-provider';

export default function HomePage() {
  const { session } = useAuth();

  return (
    <div className="page">
      <h1>Silky ERP</h1>
      <p>
        你好，{session?.displayName || session?.email}。主路径：登录 → 采购收货入库 → 销售出货扣减
        → 库存水位核对。
      </p>
      <div className="flex flex-wrap gap-3">
        <Link href="/purchase">
          <Button>采购收货</Button>
        </Link>
        <Link href="/sales">
          <Button variant="secondary">销售出货</Button>
        </Link>
        <Link href="/inventory">
          <Button variant="secondary">库存水位</Button>
        </Link>
        <Link href="/finance">
          <Button variant="secondary">财务账龄</Button>
        </Link>
        <Link href="/organization">
          <Button variant="ghost">组织权限（可管理角色）</Button>
        </Link>
      </div>
    </div>
  );
}
