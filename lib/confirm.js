// Executed by macOS osascript. Keep chat content off the process command line.
ObjC.import('Foundation');
function run() {
  const raw = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
  const json = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(raw, $.NSUTF8StringEncoding));
  const request = JSON.parse(json);
  const app = Application.currentApplication();
  app.includeStandardAdditions = true;
  const result = app.displayDialog(request.body, {
    withTitle: request.title,
    buttons: ['取消 / Cancel', '确认 / Allow'],
    defaultButton: 1,
    cancelButton: 1,
    givingUpAfter: 55,
  });
  return !result.gaveUp && result.buttonReturned === '确认 / Allow' ? 'allow' : 'cancel';
}
