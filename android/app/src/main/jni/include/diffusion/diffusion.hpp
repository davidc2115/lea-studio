// Vendored from alibaba/MNN, revision 13a0794a565e247a57802f98e8df5db5246db48f.
// Copyright (c) Alibaba Group Holding Limited. Licensed under Apache-2.0.
#ifndef MNN_DIFFUSION_HPP
#define MNN_DIFFUSION_HPP
#include <map>
#include <vector>
#include <functional>
#include <memory>
#include <string>
#include <MNN/Interpreter.hpp>
#include <MNN/expr/Expr.hpp>
#include <MNN/expr/MathOp.hpp>
#include <MNN/expr/NeuralNetWorkOp.hpp>
#include <MNN/expr/Module.hpp>
using namespace MNN;
using namespace MNN::Express;

namespace MNN {
namespace DIFFUSION {
class Tokenizer;
typedef enum {
    STABLE_DIFFUSION_1_5 = 0,
    STABLE_DIFFUSION_TAIYI_CHINESE = 1,
    SANA_DIFFUSION = 2,
    WAN2_1_T2V = 3,
    DIFFUSION_MODEL_USER
} DiffusionModelType;
class MNN_PUBLIC Diffusion {
public:
    Diffusion(std::string modelPath, DiffusionModelType modelType, MNNForwardType backendType, int memoryMode);
    virtual ~Diffusion();
    static Diffusion* createDiffusion(std::string modelPath, DiffusionModelType modelType, MNNForwardType backendType, int memoryMode);
    virtual bool run(const std::string prompt, const std::string imagePath, int iterNum, int randomSeed, std::function<void(int)> progressCallback) = 0;
    virtual bool run(const VARP input_embeds,
                     const std::string& mode,
                     const std::string& inputImagePath,
                     const std::string& outputImagePath,
                     int width,
                     int height,
                     int iterNum,
                     int randomSeed,
                     bool use_cfg,
                     float cfg_scale,
                     std::function<void(int)> progressCallback) = 0;
    virtual bool runVideo(const std::string& prompt, const std::string& outputDir, int width, int height, int frames,
                          int steps, int seed, float cfgScale, std::function<void(int)> progressCallback);
    virtual bool load() = 0;
protected:
    std::shared_ptr<Executor::RuntimeManager> runtime_manager_;
    std::vector<std::shared_ptr<Module>> mModules;
    std::string mModelPath;
    DiffusionModelType mModelType;
    int mMemoryMode;
    MNNForwardType mBackendType;
};
}
}
#endif
