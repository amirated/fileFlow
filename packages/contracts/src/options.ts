import Type, { type Static } from 'typebox';
import { LIMITS } from './limits.js';
import { OutputFormatSchema } from './enums.js';

const Dimension = Type.Integer({ minimum: 1, maximum: LIMITS.maxOutputDimension });

/**
 * Options for the `image.process` operation.
 *
 * fit mirrors Sharp: `inside` keeps the aspect ratio and fits within the box,
 * `cover` keeps it and crops to fill, `contain` keeps it and pads, `fill`
 * stretches to the exact size. With only width or only height, the ratio is
 * always kept. With neither, the image is converted without resizing.
 */
export const ImageProcessOptions = Type.Object(
  {
    format: OutputFormatSchema,
    width: Type.Optional(Dimension),
    height: Type.Optional(Dimension),
    fit: Type.Optional(
      Type.Union(
        [
          Type.Literal('inside'),
          Type.Literal('cover'),
          Type.Literal('contain'),
          Type.Literal('fill'),
        ],
        { default: 'inside' },
      ),
    ),
    withoutEnlargement: Type.Optional(Type.Boolean({ default: true })),
    quality: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  },
  { additionalProperties: false },
);
export type ImageProcessOptions = Static<typeof ImageProcessOptions>;

/** Options with every default filled in, as stored and as the worker uses them. */
export type ResolvedImageOptions = ImageProcessOptions &
  Required<Pick<ImageProcessOptions, 'fit' | 'withoutEnlargement'>>;

export function resolveImageOptions(options: ImageProcessOptions): ResolvedImageOptions {
  return {
    ...options,
    fit: options.fit ?? 'inside',
    withoutEnlargement: options.withoutEnlargement ?? true,
  };
}
