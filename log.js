addEventListener('error', e => window.mlab.log(`${e.message} @ ${e.filename}:${e.lineno}`));
addEventListener('unhandledrejection', e => window.mlab.log('Unhandled: ' + (e.reason?.stack || e.reason)));
