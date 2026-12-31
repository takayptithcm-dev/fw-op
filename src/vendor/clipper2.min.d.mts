/** Chỉ khai báo phần được dùng của clipper2-ts 3.0.1 (gộp vùng chồng nhau, toạ độ số nguyên). */
export interface Point64 {
  x: number;
  y: number;
}
export type Path64 = Point64[];
export enum FillRule {
  EvenOdd = 0,
  NonZero = 1,
  Positive = 2,
  Negative = 3,
}
export function union(subject: Path64[], fillRule: FillRule): Path64[];
