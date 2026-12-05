export const userRoom = (userId: string) => `user:${userId}`;

export const orgRoom = (orgId: string) => `org:${orgId}`;

// Boards sit under their organization so that leaving it means leaving every room that starts with its name.
export const boardRoom = (orgId: string, projectId: string) => `${orgRoom(orgId)}:project:${projectId}`;

export const isInOrg = (room: string, orgId: string) => room === orgRoom(orgId) || room.startsWith(`${orgRoom(orgId)}:`);

export const isBoard = (room: string) => room.includes(':project:');

const BOARD_MARK = ':project:';

export const parseBoard = (room: string) => {
  const at = room.indexOf(BOARD_MARK);
  if (!room.startsWith('org:') || at < 4) return undefined;
  const orgId = room.slice(4, at);
  const projectId = room.slice(at + BOARD_MARK.length);
  if (!orgId || !projectId || projectId.includes(':')) return undefined;
  return { orgId, projectId };
};
