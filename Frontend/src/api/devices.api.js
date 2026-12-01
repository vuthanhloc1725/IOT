import { get, post, patch, del } from './client';
export const list = (params) => get('/devices', params);
export const getDetail = (id) => get(`/devices/${id}`);
export const create = (body) => post('/devices', body);
export const probeAndRegister = (body) => post('/devices/probe', body);
export const update = (id, body) => patch(`/devices/${id}`, body);
export const changeLifecycle = (id, to) => post(`/devices/${id}/lifecycle`, { to });
export const sendCommand = (id, turn_on) => post(`/devices/${id}/commands`, { turn_on });
export const unlockPump = (id) => post(`/devices/${id}/pump-unlock`);
// Xóa hẳn thiết bị Ngừng sử dụng (Admin)
export const remove = (id) => del(`/devices/${id}`);
export const removeDecommissioned = (excludeType) => del(`/devices/decommissioned${excludeType ? `?excludeType=${encodeURIComponent(excludeType)}` : ''}`);
export const updateConfig = (id, config) => patch(`/devices/${id}/config`, { config });
export const listCommands = (id, params) => get(`/devices/${id}/commands`, params);
export const getReadings = (id, params) => get(`/devices/${id}/readings`, params);
