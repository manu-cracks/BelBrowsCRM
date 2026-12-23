import { describe, expect, it } from "vitest";
import { AppError, handleApiError } from "../http-error";

describe("http-error", () => {
  it("expone mensaje controlado para AppError con su código HTTP", async () => {
    const res = handleApiError(new AppError("Stock insuficiente.", 409, "NO_STOCK"), "pos");
    expect(res.status).toBe(409);
    const json = (await res.json()) as { error: string; code: string; requestId: string };
    expect(json.error).toBe("Stock insuficiente.");
    expect(json.code).toBe("NO_STOCK");
    expect(json.requestId).toBeTruthy();
  });

  it("oculta errores crudos de SQLite/D1 y responde 500 genérico", async () => {
    const res = handleApiError(
      new Error("D1_ERROR: CHECK constraint failed: products.stock >= 0"),
      "pos",
      undefined,
      "Error procesando operación POS."
    );
    expect(res.status).toBe(500);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("Error procesando operación POS.");
    expect(json.error).not.toContain("D1_ERROR");
    expect(json.error).not.toContain("CHECK");
  });

  it("mapea NO_AUTORIZADO y PROHIBIDO a 401 y 403", async () => {
    expect(handleApiError(new Error("NO_AUTORIZADO: sesión"), "test").status).toBe(401);
    expect(handleApiError(new Error("PROHIBIDO: rol"), "test").status).toBe(403);
  });
});
