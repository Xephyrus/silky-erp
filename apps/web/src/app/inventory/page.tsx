export default function InventoryPage() {
  return (
    <div className="page">
      <h1>库存</h1>
      <p>物料、仓库、库存水位与流水。受保护接口需先登录获取 JWT。</p>
      <div className="panel">
        <table className="table">
          <thead>
            <tr>
              <th>资源</th>
              <th>API</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Items</td>
              <td className="mono">GET/POST /api/v1/items</td>
            </tr>
            <tr>
              <td>Warehouses</td>
              <td className="mono">GET/POST /api/v1/warehouses</td>
            </tr>
            <tr>
              <td>Stock levels</td>
              <td className="mono">GET /api/v1/stock-levels</td>
            </tr>
            <tr>
              <td>Stock movements</td>
              <td className="mono">GET /api/v1/stock-movements</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
