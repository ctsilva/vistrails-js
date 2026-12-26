import { Engine, openFile } from '@vistrails/dataflow';
import { serve } from '@vistrails/runner';
import { read, scale, text } from './modules.js';

serve({
  async open({ file }, steps) {
    const { data } = file ? await openFile(file) : {};
    return { engine: new Engine([read, scale, text], { steps, data }), reply: undefined };
  },
});
