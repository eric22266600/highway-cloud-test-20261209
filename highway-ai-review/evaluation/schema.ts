export function object(value: unknown, label: string) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(label + " 必須為物件");
  }
  return value as Record<string, unknown>;
}

export function list<T>(value: unknown, label: string, parse: (item: unknown, label: string) => T) {
  if (!Array.isArray(value)) throw new Error(label + " 必須為陣列");
  return value.map((item, index) => parse(item, `${label}[${index}]`));
}

export function nonblank(value: unknown, label: string) {
  if (typeof value !== "string" || !value.trim()) throw new Error(label + " 需要非空文字");
  return value;
}

export function identifier(value: unknown, label: string) {
  const result = nonblank(value, label);
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(result)) throw new Error(label + " 識別碼格式錯誤");
  return result;
}

export function hash(value: unknown, label: string) {
  const result = nonblank(value, label);
  if (!/^[a-f0-9]{64}$/.test(result)) throw new Error(label + " 需要 SHA-256");
  return result;
}

export function instant(value: unknown, label: string) {
  const result = nonblank(value, label);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(result) ||
      !Number.isFinite(Date.parse(result))) throw new Error(label + " 需要 UTC 時間");
  return result;
}

export function integer(value: unknown, label: string) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(label + " 必須為非負整數");
  }
  return value;
}

export function unique(values: string[], label: string) {
  if (new Set(values).size !== values.length) throw new Error(label + " 有重複識別碼");
}
