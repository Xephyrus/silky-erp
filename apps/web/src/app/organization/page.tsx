export default function OrganizationPage() {
  return (
    <div className="page">
      <h1>组织权限</h1>
      <p>
        登录：<span className="mono">POST /api/v1/auth/login</span> → Bearer JWT。租户从
        token 解析，不再使用 <span className="mono">x-tenant-id</span>。
      </p>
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
              <td>Login</td>
              <td className="mono">POST /api/v1/auth/login</td>
            </tr>
            <tr>
              <td>Me</td>
              <td className="mono">GET /api/v1/auth/me</td>
            </tr>
            <tr>
              <td>Organizations</td>
              <td className="mono">GET/POST /api/v1/organizations</td>
            </tr>
            <tr>
              <td>Users / Roles</td>
              <td className="mono">GET /api/v1/users · GET /api/v1/roles</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
