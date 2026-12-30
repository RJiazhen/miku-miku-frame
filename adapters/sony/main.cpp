#include <cstdlib>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <filesystem>
#include <iostream>
#include <mutex>
#include <string>
#include <thread>
#include "CrDeviceProperty.h"
#include "CameraRemote_SDK.h"
#include "IDeviceCallback.h"

using namespace std::chrono_literals;
namespace sdk = SCRSDK;
namespace fs = std::filesystem;
using Text = std::basic_string<CrChar>;

// SDK releases use different spellings for the connection version type.
template<class T> struct Argument;
template<class C, class A> struct Argument<void(C::*)(A)> { using type = A; };
using Version = Argument<decltype(&sdk::IDeviceCallback::OnConnected)>::type;

struct Events final : sdk::IDeviceCallback {
    std::mutex mutex;
    std::condition_variable cv;
    bool connected=false, failed=false, downloaded=false;

    /** Signal SDK state without doing I/O on the callback thread. */
    void signal(bool& flag) {
        std::lock_guard<std::mutex> guard(mutex);
        flag=true;
        cv.notify_all();
    }
    /** Wait for either completion or disconnection. */
    bool wait(bool& flag, std::chrono::seconds limit) {
        std::unique_lock<std::mutex> guard(mutex);
        return cv.wait_for(guard, limit, [&]{return flag || failed;}) && !failed;
    }
    /** Mark the remote-control session ready. */
    void OnConnected(Version) override { signal(connected); }
    /** Stop accepting commands after disconnect. */
    void OnDisconnected(CrInt32u) override { signal(failed); }
    /** Propagate a camera error without retrying an exposure. */
    void OnError(CrInt32u) override { signal(failed); }
    /** Ignore downloads unrelated to still-image transfer. */
    void OnCompleteDownload(CrChar*, CrInt32u type) override {
        if(type==0xffffffffu) signal(downloaded);
    }
};

/** Read and release a scalar property. Missing properties never imply a focal length. */
bool property(int64_t handle, uint32_t code, uint64_t& value) {
    sdk::CrDeviceProperty* list=nullptr;
    int32_t count=0;
    auto error=sdk::GetSelectDeviceProperties(handle,1,&code,&list,&count);
    bool valid=!error && list && count==1;
    if(valid) value=list[0].GetCurrentValue();
    if(list) sdk::ReleaseDeviceProperties(handle,list);
    return valid;
}

/** Report only optical distance in thousandths of a millimeter, never percentages. */
double focal(int64_t handle) {
    uint64_t unit=0, raw=0;
    if(property(handle,sdk::CrDeviceProperty_ZoomDistanceUnitSetting,unit)
        && unit!=sdk::CrZoomDistanceUnitSetting_mm) return 0;
    if(!property(handle,sdk::CrDeviceProperty_ZoomDistance,raw) || raw<1000 || raw>3000000) return 0;
    return raw/1000.0;
}

/** Use one new transfer folder per exposure to exclude stale JPEGs. */
bool capture(int64_t handle, Events& events, unsigned index, const fs::path& root) {
    auto folder=root/std::to_string(index);
    if(!fs::create_directory(folder)) return false;
    auto path=folder.native();
    Text prefix={'M','M','F'};
    if(sdk::SetSaveInfo(handle,path.data(),prefix.data(),-1)) return false;
    {
        std::lock_guard<std::mutex> guard(events.mutex);
        events.downloaded=false;
    }
    if(sdk::SendCommand(handle,sdk::CrCommandId_Release,sdk::CrCommandParam_Down)) return false;
    std::this_thread::sleep_for(50ms);
    if(sdk::SendCommand(handle,sdk::CrCommandId_Release,sdk::CrCommandParam_Up)) return false;
    return events.wait(events.downloaded,25s);
}

/** Control exactly one USB camera. Never choose between multiple attached bodies. */
int run(sdk::ICrEnumCameraObjectInfo* devices, Events& events, int64_t& handle) {
    if(!devices || devices->GetCount()!=1) return 2;
    auto* camera=const_cast<sdk::ICrCameraObjectInfo*>(devices->GetCameraObjectInfo(0));
    if(!camera || !camera->GetConnectionTypeName() ||
        Text(camera->GetConnectionTypeName())!=Text{'U','S','B'}) return 3;
    if(sdk::Connect(camera,&events,&handle) || !events.wait(events.connected,10s)) return 4;
    const auto root=fs::u8path(std::getenv("MMF_SONY_TRANSFER"));
    unsigned index=0;
    std::string command;
    while(std::getline(std::cin,command) && command!="quit") {
        if(!events.wait(events.connected,0s)) return 5;
        if(command=="status") {
            const auto mm=focal(handle);
            std::cout<<"MMF status "<<mm<<std::endl;
        } else if(command=="capture") {
            if(!capture(handle,events,++index,root)) return 6;
            std::cout<<"MMF photo "<<index<<std::endl;
        } else return 7;
    }
    return 0;
}

/** Keep SDK callbacks alive until both the session and SDK have been released. */
int main(int argc, char** argv) {
    const bool probe=argc==2 && std::string(argv[1])=="--probe";
    if(!probe && (argc!=1 || !std::getenv("MMF_SONY_TRANSFER"))) return 1;
    if(!sdk::Init()) {
        std::cerr<<"Sony SDK initialization failed"<<std::endl;
        return 1;
    }
    Events events;
    int64_t handle=0;
    sdk::ICrEnumCameraObjectInfo* devices=nullptr;
    int result=1;
    try {
        auto error=sdk::EnumCameraObjects(&devices,3);
        if(probe) {
            auto v=sdk::GetSDKVersion();
            unsigned usb=0;
            for(unsigned i=0; devices && i<devices->GetCount(); ++i) {
                auto camera=devices->GetCameraObjectInfo(i);
                if(camera && camera->GetConnectionTypeName() &&
                    Text(camera->GetConnectionTypeName())==Text{'U','S','B'}) ++usb;
            }
            std::cout<<"Sony SDK "<<(v>>24)<<"."<<((v>>16)&255)<<"."<<((v>>8)&255)
                     <<" USB="<<usb<<" total="<<(devices?devices->GetCount():0)<<std::endl;
            result=error?1:0;
        } else if(!error) result=run(devices,events,handle);
        if(error) std::cerr<<"Sony enumeration error 0x"<<std::hex<<error<<std::endl;
    } catch(const std::exception& error) { std::cerr<<error.what()<<std::endl; }
    if(handle) {
        sdk::Disconnect(handle);
        events.wait(events.failed,3s);
        sdk::ReleaseDevice(handle);
    }
    if(devices) devices->Release();
    sdk::Release();
    return result;
}
