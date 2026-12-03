export default function SalesPage() {
  return (
    <div className="page">
      <h1>销售</h1>
      <p>销售出货会校验并扣减库存，库存不足返回 CONFLICT。</p>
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
              <td>Customers</td>
              <td className="mono">GET/POST /api/v1/customers</td>
            </tr>
            <tr>
              <td>Sales orders</td>
              <td className="mono">GET/POST /api/v1/sales-orders</td>
            </tr>
            <tr>
              <td>Ship</td>
              <td className="mono">POST /api/v1/sales-orders/:id/ship</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
