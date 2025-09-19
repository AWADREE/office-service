export interface RenderRequestBody {
  file_template: string;
  data?: Record<string, any>;
  options?: { strict?: boolean; locale?: string };
}

export interface TemplateMeta {
  file: string;
  required?: string[];
}

export interface RenderResult {
  pdfPath?: string;
  pdfBuffer?: Buffer;
  filename: string;
  size: number;
}
