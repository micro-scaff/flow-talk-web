import {
  apiClient
} from "~/request";

import type {
  IDataDeleteDevice
} from "./type";

function dataDeleteDevice(deviceId: string): Promise<IDataDeleteDevice> {
  return apiClient.delete<IDataDeleteDevice>(`/api/devices?device_id=${encodeURIComponent(deviceId)}`);
}

export { dataDeleteDevice };
export type { IDataDeleteDevice } from "./type";
