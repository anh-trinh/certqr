export interface Removal {
  code: "removed-external-resource" | "removed-content" | "unknown-font";
  detail: string;
}

export type Note = (code: Removal["code"], detail: string) => void;
