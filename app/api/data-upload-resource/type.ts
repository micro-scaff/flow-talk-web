import type {
  IDataResource
} from "../shared/type";

export interface IParamsUploadResource {
  ["conversation_id"]?: number;
  file: File;
  purpose: "avatar" | "attachment";
  type: "image" | "video";
}

export type IDataUploadResource = IDataResource;
