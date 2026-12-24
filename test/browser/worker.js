import { Engine } from '@vistrails/dataflow';
import { serve } from '@vistrails/runner';
import { read, scale, text } from './modules.js';

serve({ open: async (_, steps) => ({ engine: new Engine([read, scale, text], { steps }), reply: undefined }) });
