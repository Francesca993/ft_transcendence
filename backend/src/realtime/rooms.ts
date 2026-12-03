export const userRoom = (userId: string) => `user:${userId}`;

export const orgRoom = (orgId: string) => `org:${orgId}`;

// Boards sit under their organization so that leaving it means leaving every room that starts with its name.
export const boardRoom = (orgId: string, projectId: string) => `${orgRoom(orgId)}:project:${projectId}`;

export const isInOrg = (room: string, orgId: string) => room === orgRoom(orgId) || room.startsWith(`${orgRoom(orgId)}:`);

export const isBoard = (room: string) => room.includes(':project:');
