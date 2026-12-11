import { createContext } from 'react';
import type { ImageConfigComplete } from './image-config';

export const ImageConfigContext = createContext<Partial<ImageConfigComplete> | null>(null);
