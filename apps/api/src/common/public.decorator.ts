import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'silky:isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
