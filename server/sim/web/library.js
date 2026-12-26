// How a sketch speaks to the page. Linked into the one script that runs every sketch (server/web.ts).
addToLibrary({
  bb_say__proxy: 'async',
  bb_say__deps: ['$UTF8ToString', 'free'],
  bb_say: (text) => { const line = UTF8ToString(text); _free(text); Module['bbSay'](line); },
});
