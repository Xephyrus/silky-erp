export default function PurchasePage() {
  return (
    <div className="page">
      <h1>采购</h1>
      <p>采购收货会写入库存入库流水，并更新库存水位。</p>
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
              <td>Vendors</td>
              <td className="mono">GET/POST /api/v1/vendors</td>
            </tr>
            <tr>
              <td>Purchase orders</td>
              <td className="mono">GET/POST /api/v1/purchase-orders</td>
            </tr>
            <tr>
              <td>Receive</td>
              <td className="mono">POST /api/v1/purchase-orders/:id/receive</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
