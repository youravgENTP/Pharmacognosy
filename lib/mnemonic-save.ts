import type { StudyBlock, StudyItem } from "@/lib/db/schema";

export type MnemonicContent = { items: StudyItem[]; blocks: StudyBlock[] };
export type MnemonicSaveFailureKind = "network" | "authentication" | "validation" | "not-found" | "server" | "response" | "verification";

export class MnemonicSaveError extends Error {
  constructor(
    public readonly kind: MnemonicSaveFailureKind,
    message: string,
    public readonly status?: number,
    public readonly paths: string[] = [],
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "MnemonicSaveError";
  }
}

export function compareMnemonicContent(expected: MnemonicContent, actual: unknown) {
  const differences: string[] = [];
  compareValue(expected, actual, "", differences);
  return { equal: differences.length === 0, differences };
}

export async function persistMnemonicContent<T extends MnemonicContent>(
  request: (input: string, init: RequestInit) => Promise<Response>,
  url: string,
  snapshot: MnemonicContent,
): Promise<T> {
  let response: Response;
  try {
    response = await request(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(snapshot) });
  } catch (cause) {
    throw new MnemonicSaveError("network", "네트워크 오류로 암기법을 저장하지 못했습니다.", undefined, [], { cause });
  }

  const body = await readJson(response);
  if (!response.ok) throw responseError(response.status, body);
  if (!body || typeof body !== "object") throw new MnemonicSaveError("response", "서버가 올바른 저장 결과를 반환하지 않았습니다.", response.status);

  const savedContent = { items: (body as Record<string, unknown>).items, blocks: (body as Record<string, unknown>).blocks };
  const comparison = compareMnemonicContent(snapshot, savedContent);
  if (!comparison.equal) {
    throw new MnemonicSaveError(
      "verification",
      `암기법 서버 검증 결과가 편집 내용과 일치하지 않습니다. (${comparison.differences.slice(0, 3).join(", ")})`,
      response.status,
      comparison.differences,
    );
  }
  return body as T;
}

function compareValue(expected: unknown, actual: unknown, path: string, differences: string[]) {
  if (differences.length >= 20 || Object.is(expected, actual)) return;
  if (Array.isArray(expected) || Array.isArray(actual)) {
    if (!Array.isArray(expected) || !Array.isArray(actual)) return addDifference(path, differences);
    if (expected.length !== actual.length) differences.push(`${path || "content"}.$length`);
    for (let index = 0; index < Math.min(expected.length, actual.length); index += 1) compareValue(expected[index], actual[index], `${path}[${index}]`, differences);
    return;
  }
  if (isRecord(expected) || isRecord(actual)) {
    if (!isRecord(expected) || !isRecord(actual)) return addDifference(path, differences);
    const expectedKeys = Object.keys(expected).filter((key) => expected[key] !== undefined).sort();
    const actualKeys = Object.keys(actual).filter((key) => actual[key] !== undefined).sort();
    for (const key of new Set([...expectedKeys, ...actualKeys])) {
      const childPath = path ? `${path}.${key}` : key;
      if (!expectedKeys.includes(key) || !actualKeys.includes(key)) addDifference(childPath, differences);
      else compareValue(expected[key], actual[key], childPath, differences);
    }
    return;
  }
  addDifference(path, differences);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function addDifference(path: string, differences: string[]) {
  differences.push(path || "content");
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");
  if (!text) return undefined;
  try { return JSON.parse(text); }
  catch { throw new MnemonicSaveError("response", "서버 응답을 해석하지 못했습니다.", response.status); }
}

function responseError(status: number, body: unknown) {
  const record = isRecord(body) ? body : {};
  const issues = Array.isArray(record.issues) ? record.issues.flatMap((issue) => {
    if (!isRecord(issue)) return [];
    const path = Array.isArray(issue.path) ? issue.path.join(".") : "";
    const message = typeof issue.message === "string" ? issue.message : "유효하지 않은 값";
    return [{ path, message }];
  }) : [];
  const detail = issues.length ? issues.slice(0, 3).map((issue) => `${issue.path || "payload"}: ${issue.message}`).join("; ") : typeof record.error === "string" ? record.error : undefined;
  const paths = issues.map((issue) => issue.path).filter(Boolean);
  if (status === 400) return new MnemonicSaveError("validation", detail ? `입력값 검증 실패 — ${detail}` : "암기법 입력값 검증에 실패했습니다.", status, paths);
  if (status === 401 || status === 403) return new MnemonicSaveError("authentication", "로그인이 만료되었거나 저장 권한이 없습니다.", status);
  if (status === 404) return new MnemonicSaveError("not-found", "저장할 생약 데이터카드를 찾지 못했습니다.", status);
  return new MnemonicSaveError("server", detail ?? "서버 또는 데이터베이스 오류로 암기법을 저장하지 못했습니다.", status);
}
