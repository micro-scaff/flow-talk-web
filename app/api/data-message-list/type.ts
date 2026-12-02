import type {
  IDataMessagePage
} from "../shared/type";

export interface IParamsMessageList {
  ["around_id"]?: number;
  ["before_id"]?: number;
  ["conversation_id"]: number;
  ["known_ids"]?: number[];
  limit?: number;
}

export type IDataMessageList = IDataMessagePage;
