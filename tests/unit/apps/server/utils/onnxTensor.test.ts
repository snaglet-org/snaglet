import { toBigIntTensor } from '@server/utils/onnxTensor';

describe('toBigIntTensor', () => {
  it('builds an int64 BigInt64Array tensor with copied dimensions', () => {
    const dims = [2, 2] as const;
    const tensor = toBigIntTensor([3, 0, 8, 1], dims);

    expect(tensor.type).toBe('int64');
    expect(tensor.data).toBeInstanceOf(BigInt64Array);
    expect(Array.from(tensor.data as BigInt64Array)).toEqual([3n, 0n, 8n, 1n]);
    expect(tensor.dims).toEqual([2, 2]);
    expect(tensor.dims).not.toBe(dims);
  });

  it('fills sparse or missing entries with zero', () => {
    const sparse: number[] = [];
    sparse[0] = 5;
    sparse[2] = 9;

    const tensor = toBigIntTensor(sparse, [1, 3]);

    expect(tensor.type).toBe('int64');
    expect(Array.from(tensor.data as BigInt64Array)).toEqual([5n, 0n, 9n]);
    expect(tensor.dims).toEqual([1, 3]);
  });
});
