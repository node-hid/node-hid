// -*- C++ -*-

// Copyright Hans Huebner and contributors. All rights reserved.
// Permission is hereby granted, free of charge, to any person
// obtaining a copy of this software and associated documentation
// files (the "Software"), to deal in the Software without
// restriction, including without limitation the rights to use, copy,
// modify, merge, publish, distribute, sublicense, and/or sell copies
// of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:

// The above copyright notice and this permission notice shall be
// included in all copies or substantial portions of the Software.

// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
// FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
// IN THE SOFTWARE.

#include <sstream>
#include <vector>
#include <new>

#include "devices.h"
#include "util.h"
#include "HID.h"

#if defined(__APPLE__)
#include "../hidapi/mac/hidapi_darwin.h"
#endif

HID::HID(const Napi::CallbackInfo &info)
    : Napi::ObjectWrap<HID>(info)
{
  Napi::Env env = info.Env();

  if (!info.IsConstructCall())
  {
    Napi::TypeError::New(env, "HID function can only be used as a constructor").ThrowAsJavaScriptException();
    return;
  }

  auto appCtx = ApplicationContext::get();
  if (!appCtx)
  {
    Napi::TypeError::New(env, "hidapi not initialized").ThrowAsJavaScriptException();
    return;
  }

  auto argsLength = info.Length();

  if (argsLength < 1)
  {
    Napi::TypeError::New(env, "HID constructor requires at least one argument").ThrowAsJavaScriptException();
    return;
  }

  bool isNonExclusiveBool = false;
  if (argsLength > 1)
  {
    // We check if we have an optional param
    if (info[argsLength - 1].IsObject())
    {
      argsLength -= 1;

#if defined(__APPLE__)
      Napi::Object options = info[argsLength].As<Napi::Object>();
      Napi::Value isNonExclusiveMode = options.Get("nonExclusive");
      if (!isNonExclusiveMode.IsBoolean())
      {
        Napi::TypeError::New(env, "nonExclusive flag should be a boolean").ThrowAsJavaScriptException();
        return;
      }
      isNonExclusiveBool = isNonExclusiveMode.As<Napi::Boolean>().Value();
#endif
    }
  }

  if (argsLength == 1)
  {
    // open by path
    if (!info[0].IsString())
    {
      Napi::TypeError::New(env, "Device path must be a string").ThrowAsJavaScriptException();
      return;
    }

    std::string path = info[0].As<Napi::String>().Utf8Value();
    std::string openError;
    {
      std::unique_lock<std::mutex> lock(appCtx->enumerateLock);
#if defined(__APPLE__)
      // The exclusivity flag is process-global, so it must be applied while holding
      // the lock that serializes all open calls
      hid_darwin_set_open_exclusive(isNonExclusiveBool ? 0 : 1);
#else
      // silence unused variable warning
      (void)isNonExclusiveBool;
#endif
      _hidHandle = hid_open_path(path.c_str());
      if (!_hidHandle)
      {
        openError = appendLastHidError(nullptr, "cannot open device with path " + path);
      }
    }

    if (!_hidHandle)
    {
      Napi::TypeError::New(env, openError).ThrowAsJavaScriptException();
      return;
    }
  }
  else
  {
    if (!info[0].IsNumber() || !info[1].IsNumber())
    {
      Napi::TypeError::New(env, "VendorId and ProductId must be integers").ThrowAsJavaScriptException();
      return;
    }

    int32_t vendorId = info[0].As<Napi::Number>().Int32Value();
    int32_t productId = info[1].As<Napi::Number>().Int32Value();
    std::wstring wserialstr;
    const wchar_t *wserialptr = nullptr;
    if (argsLength > 2)
    {
      if (!info[2].IsString())
      {
        Napi::TypeError::New(env, "Serial must be a string").ThrowAsJavaScriptException();
        return;
      }

      auto serialstr = info[2].As<Napi::String>().Utf16Value();
      wserialstr = u16_to_wide(serialstr);
      wserialptr = wserialstr.c_str();
    }

    std::string openError;
    {
      std::unique_lock<std::mutex> lock(appCtx->enumerateLock);
#if defined(__APPLE__)
      hid_darwin_set_open_exclusive(isNonExclusiveBool ? 0 : 1);
#else
      // silence unused variable warning
      (void)isNonExclusiveBool;
#endif
      _hidHandle = hid_open(vendorId, productId, wserialptr);
      if (!_hidHandle)
      {
        std::ostringstream os;
        os << "cannot open device with vendor id 0x" << std::hex << vendorId << " and product id 0x" << productId;
        openError = appendLastHidError(nullptr, os.str());
      }
    }

    if (!_hidHandle)
    {
      Napi::TypeError::New(env, openError).ThrowAsJavaScriptException();
      return;
    }
  }
}

void HID::closeHandle()
{
  if (_hidHandle)
  {
    hid_close(_hidHandle);
    _hidHandle = 0;
  }
}

class ReadWorker : public Napi::AsyncWorker
{
public:
  ReadWorker(HID *hid, Napi::Function &callback)
      : Napi::AsyncWorker(hid->Value(), callback), _hid(hid) {}

  ~ReadWorker()
  {
    if (buf != nullptr)
    {
      delete[] buf;
    }
  }
  // This code will be executed on the worker thread
  void Execute() override
  {
    // _readRunning was already set by HID::read on the main thread, which
    // guarantees close() refuses while this worker is pending or running

    int mswait = 50;
    while (len == 0 && !_hid->_readInterrupt && _hid->_hidHandle != nullptr)
    {
      len = hid_read_timeout(_hid->_hidHandle, buf, READ_BUFF_MAXSIZE, mswait);
    }
    if (len <= 0)
    {
      SetError(appendLastHidReadError(_hid->_hidHandle, "could not read from HID device"));
    }

    _hid->_readRunning = false;
  }

  void OnOK() override
  {
    auto buffer = Napi::Buffer<unsigned char>::Copy(Env(), buf, len);
    Callback().Call({Env().Null(), buffer});
  }

  void OnWorkComplete(Napi::Env env, napi_status status) override
  {
    try
    {
      Napi::AsyncWorker::OnWorkComplete(env, status);
    }
    catch (...)
    {
      // The env is terminating, so the callback cannot be invoked and rethrowing into
      // JS failed, skipping the internal Destroy(). Nothing can observe the callback
      // now; just make sure this worker is still freed
      Destroy();
    }
  }

private:
  HID *_hid;
  unsigned char *buf = new unsigned char[READ_BUFF_MAXSIZE];
  int len = 0;
};

Napi::Value HID::read(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (info.Length() != 1 || !info[0].IsFunction())
  {
    Napi::TypeError::New(env, "need one callback function argument in read").ThrowAsJavaScriptException();
    return env.Null();
  }

  if (!_hidHandle)
  {
    Napi::TypeError::New(env, "Cannot access closed device").ThrowAsJavaScriptException();
    return env.Null();
  }

  // Claim the read flag here on the main thread, not in the worker, so that
  // close() cannot free the handle while a queued worker has yet to start
  if (this->_readRunning.exchange(true))
  {
    Napi::TypeError::New(env, "read is already running").ThrowAsJavaScriptException();
    return env.Null();
  }

  this->_readInterrupt = false;

  auto callback = info[0].As<Napi::Function>();
  auto job = new ReadWorker(this, callback);
  job->Queue();

  return env.Null();
}

Napi::Value HID::readInterrupt(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  this->_readInterrupt = true;

  return env.Null();
}

Napi::Value HID::readSync(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (info.Length() != 0)
  {
    Napi::TypeError::New(env, "readSync needs zero length parameter").ThrowAsJavaScriptException();
    return env.Null();
  }

  if (!_hidHandle)
  {
    Napi::TypeError::New(env, "Cannot access closed device").ThrowAsJavaScriptException();
    return env.Null();
  }

  if (_readRunning)
  {
    Napi::TypeError::New(env, "Cannot use readSync while read is running").ThrowAsJavaScriptException();
    return env.Null();
  }

  unsigned char buff_read[READ_BUFF_MAXSIZE];
  int returnedLength = hid_read(_hidHandle, buff_read, sizeof buff_read);
  if (returnedLength == -1)
  {
    Napi::TypeError::New(env, appendLastHidReadError(_hidHandle, "could not read data from device")).ThrowAsJavaScriptException();
    return env.Null();
  }

  Napi::Array retval = Napi::Array::New(env, returnedLength);
  for (int i = 0; i < returnedLength; i++)
  {
    retval.Set(i, Napi::Number::New(env, buff_read[i]));
  }
  return retval;
}

Napi::Value HID::readTimeout(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (info.Length() != 1 || !info[0].IsNumber())
  {
    Napi::TypeError::New(env, "readTimeout needs time out parameter").ThrowAsJavaScriptException();
    return env.Null();
  }

  if (!_hidHandle)
  {
    Napi::TypeError::New(env, "Cannot access closed device").ThrowAsJavaScriptException();
    return env.Null();
  }

  if (_readRunning)
  {
    Napi::TypeError::New(env, "Cannot use readTimeout while read is running").ThrowAsJavaScriptException();
    return env.Null();
  }

  const int timeout = info[0].As<Napi::Number>().Uint32Value();
  unsigned char buff_read[READ_BUFF_MAXSIZE];
  int returnedLength = hid_read_timeout(_hidHandle, buff_read, sizeof buff_read, timeout);
  if (returnedLength == -1)
  {
    Napi::TypeError::New(env, appendLastHidReadError(_hidHandle, "could not read data from device")).ThrowAsJavaScriptException();
    return env.Null();
  }

  Napi::Array retval = Napi::Array::New(env, returnedLength);
  for (int i = 0; i < returnedLength; i++)
  {
    retval.Set(i, Napi::Number::New(env, buff_read[i]));
  }
  return retval;
}

Napi::Value HID::getFeatureReport(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (info.Length() != 2 || !info[0].IsNumber() || !info[1].IsNumber())
  {
    Napi::TypeError::New(env, "need report ID and length parameters in getFeatureReport").ThrowAsJavaScriptException();
    return env.Null();
  }

  if (!_hidHandle)
  {
    Napi::TypeError::New(env, "Cannot access closed device").ThrowAsJavaScriptException();
    return env.Null();
  }

  const uint8_t reportId = info[0].As<Napi::Number>().Uint32Value();
  int bufSize = 0;
  std::string lengthError = parseFeatureReportLength(info[1], &bufSize);
  if (!lengthError.empty())
  {
    Napi::TypeError::New(env, lengthError).ThrowAsJavaScriptException();
    return env.Null();
  }

  std::vector<unsigned char> buf(bufSize);
  buf[0] = reportId;

  int returnedLength = hid_get_feature_report(_hidHandle, buf.data(), bufSize);
  if (returnedLength == -1)
  {
    Napi::TypeError::New(env, appendLastHidError(_hidHandle, "could not get feature report from device")).ThrowAsJavaScriptException();
    return env.Null();
  }
  if (returnedLength > bufSize)
  {
    returnedLength = bufSize;
  }

  Napi::Array retval = Napi::Array::New(env, returnedLength);
  for (int i = 0; i < returnedLength; i++)
  {
    retval.Set(i, Napi::Number::New(env, buf[i]));
  }
  return retval;
}

Napi::Value HID::getInputReport(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  uint8_t reportId;
  size_t bufSize;
  std::string parameterError = parseInputReportParameters(info, reportId, bufSize);
  if (parameterError != "")
  {
    Napi::TypeError::New(env, parameterError).ThrowAsJavaScriptException();
    return env.Null();
  }

  if (!_hidHandle)
  {
    Napi::TypeError::New(env, "Cannot access closed device").ThrowAsJavaScriptException();
    return env.Null();
  }

  std::vector<unsigned char> buf;
  try
  {
    buf.resize(bufSize);
  }
  catch (const std::bad_alloc &)
  {
    Napi::Error::New(env, "could not allocate input report buffer").ThrowAsJavaScriptException();
    return env.Null();
  }
  buf[0] = reportId;

  int returnedLength = hid_get_input_report(_hidHandle, buf.data(), buf.size());
  if (returnedLength < 0)
  {
    Napi::TypeError::New(env, appendLastHidError(_hidHandle, "could not get input report from device")).ThrowAsJavaScriptException();
    return env.Null();
  }
  if (static_cast<size_t>(returnedLength) > buf.size())
  {
    Napi::TypeError::New(env, "invalid input report length returned by device").ThrowAsJavaScriptException();
    return env.Null();
  }

  Napi::Array retval = Napi::Array::New(env, returnedLength);
  for (int i = 0; i < returnedLength; i++)
  {
    retval.Set(i, Napi::Number::New(env, buf[i]));
  }
  return retval;
}

Napi::Value HID::sendFeatureReport(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (info.Length() != 1)
  {
    Napi::TypeError::New(env, "need report (including id in first byte) only in sendFeatureReport").ThrowAsJavaScriptException();
    return env.Null();
  }

  std::vector<unsigned char> message;
  std::string copyError = copyArrayOrBufferIntoVector(info[0], message);
  if (copyError != "")
  {
    Napi::TypeError::New(env, copyError).ThrowAsJavaScriptException();
    return env.Null();
  }

  if (!_hidHandle)
  {
    Napi::TypeError::New(env, "Cannot access closed device").ThrowAsJavaScriptException();
    return env.Null();
  }

  int returnedLength = hid_send_feature_report(_hidHandle, message.data(), message.size());
  if (returnedLength == -1)
  { // Not sure if there would ever be a valid return value of 0.
    Napi::TypeError::New(env, appendLastHidError(_hidHandle, "could not send feature report to device")).ThrowAsJavaScriptException();
    return env.Null();
  }

  return Napi::Number::New(env, returnedLength);
}

Napi::Value HID::close(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (this->_readRunning)
  {
    Napi::TypeError::New(env, "read is still running").ThrowAsJavaScriptException();
    return env.Null();
  }

  this->closeHandle();
  return env.Null();
}

Napi::Value HID::setNonBlocking(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (info.Length() != 1)
  {
    Napi::TypeError::New(env, "Expecting a 1 to enable, 0 to disable as the first argument.").ThrowAsJavaScriptException();
    return env.Null();
  }

  if (!_hidHandle)
  {
    Napi::TypeError::New(env, "Cannot access closed device").ThrowAsJavaScriptException();
    return env.Null();
  }

  int blockStatus;
  if (info[0].IsBoolean())
  {
    blockStatus = info[0].As<Napi::Boolean>().Value() ? 1 : 0;
  }
  else if (info[0].IsNumber())
  {
    blockStatus = info[0].As<Napi::Number>().Int32Value() ? 1 : 0;
  }
  else
  {
    Napi::TypeError::New(env, "Expecting a 1 to enable, 0 to disable as the first argument.").ThrowAsJavaScriptException();
    return env.Null();
  }

  int res = hid_set_nonblocking(_hidHandle, blockStatus);
  if (res < 0)
  {
    Napi::TypeError::New(env, appendLastHidError(_hidHandle, "Error setting non-blocking mode")).ThrowAsJavaScriptException();
    return env.Null();
  }

  return env.Null();
}

Napi::Value HID::write(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (info.Length() != 1)
  {
    Napi::TypeError::New(env, "HID write requires one argument").ThrowAsJavaScriptException();
    return env.Null();
  }

  std::vector<unsigned char> message;
  std::string copyError = copyArrayOrBufferIntoVector(info[0], message);
  if (copyError != "")
  {
    Napi::TypeError::New(env, copyError).ThrowAsJavaScriptException();
    return env.Null();
  }

  if (!_hidHandle)
  {
    Napi::TypeError::New(env, "Cannot write to closed device").ThrowAsJavaScriptException();
    return env.Null();
  }

  int returnedLength = hid_write(_hidHandle, message.data(), message.size());
  if (returnedLength < 0)
  {
    Napi::TypeError::New(env, appendLastHidError(_hidHandle, "Cannot write to hid device")).ThrowAsJavaScriptException();
    return env.Null();
  }

  return Napi::Number::New(env, returnedLength);
}

Napi::Value HID::getDeviceInfo(const Napi::CallbackInfo &info)
{
  Napi::Env env = info.Env();

  if (!_hidHandle)
  {
    Napi::TypeError::New(env, "Cannot access closed device").ThrowAsJavaScriptException();
    return env.Null();
  }

  hid_device_info *dev = hid_get_device_info(_hidHandle);
  if (!dev)
  {
    Napi::TypeError::New(env, appendLastHidError(_hidHandle, "Unable to get device info")).ThrowAsJavaScriptException();
    return env.Null();
  }

  return generateDeviceInfo(env, dev);
}

Napi::Value HID::Initialize(Napi::Env &env)
{

  Napi::Function ctor = DefineClass(env, "HID", {
                                                    InstanceMethod("close", &HID::close),
                                                    InstanceMethod("read", &HID::read),
                                                    InstanceMethod("readInterrupt", &HID::readInterrupt),
                                                    InstanceMethod("write", &HID::write, napi_enumerable),
                                                    InstanceMethod("getFeatureReport", &HID::getFeatureReport, napi_enumerable),
                                                    InstanceMethod("getInputReport", &HID::getInputReport, napi_enumerable),
                                                    InstanceMethod("sendFeatureReport", &HID::sendFeatureReport, napi_enumerable),
                                                    InstanceMethod("setNonBlocking", &HID::setNonBlocking, napi_enumerable),
                                                    InstanceMethod("readSync", &HID::readSync, napi_enumerable),
                                                    InstanceMethod("readTimeout", &HID::readTimeout, napi_enumerable),
                                                    InstanceMethod("getDeviceInfo", &HID::getDeviceInfo, napi_enumerable),
                                                });

  return ctor;
}
