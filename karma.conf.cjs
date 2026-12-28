module.exports = function (config) {
  config.set({
    frameworks: ['jasmine', '@angular-devkit/build-angular'],
    plugins: [
      require('karma-jasmine'),
      require('karma-chrome-launcher'),
      require('karma-jasmine-html-reporter'),
      require('karma-coverage'),
      require('@angular-devkit/build-angular/plugins/karma')
    ],
    customLaunchers: {
      ChromeHeadlessNoGpu: {
        base: 'ChromeHeadless',
        flags: [
          '--disable-gpu',
          '--disable-gpu-compositing',
          '--disable-gpu-sandbox',
          '--disable-features=VizDisplayCompositor,UseSkiaRenderer',
          '--no-sandbox'
        ]
      }
    },
    // OCR tests execute the actual local WASM worker over several regions;
    // keep Karma connected while a long CPU-only OCR pass is in progress.
    browserNoActivityTimeout: 90000,
    browserDisconnectTimeout: 10000
  });
};
