/** Report every PENDING routing snapshot so FG complete is allowed. */
export async function completeAllWorkOrderOperations(req, token, workOrderId) {
  const wo = await req(`/work-orders/${workOrderId}`, { token });
  let latest = wo;
  for (const op of wo.operations ?? []) {
    if (op.status !== 'PENDING') continue;
    latest = await req(
      `/work-orders/${workOrderId}/operations/${op.id}/complete`,
      { method: 'POST', token },
    );
  }
  return latest;
}
