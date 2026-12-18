// MNN Diffusion API header, vendored from alibaba/MNN (Apache-2.0).
// Pinned upstream revision: 13a0794a565e247a57802f98e8df5db5246db48f
#ifndef LEA_MNN_DIFFUSION_HPP
#define LEA_MNN_DIFFUSION_HPP

#include <functional>
#include <string>
#include <MNN/Interpreter.hpp>
#include <MNN/expr/Expr.hpp>
#include <MNN/expr/MathOp.hpp>
#include <MNN/expr/NeuralNetWorkOp.hpp>
#include <MNN/expr/Module.hpp>

namespace MNN {
namespace DIFFUSION {
enum DiffusionModelType {
    STABLE_DIFFUSION_1_5 = 0,
    STABLE_DIFFUSION_TAIYI_CHINESE = 1,
    SANA_DIFFUSION = 2,
    WAN2_1_T2V = 3,
    DIFFUSION_MODEL_USER
};
class Diffusion {
public:
    static Diffusion* createDiffusion(std::string modelPath, DiffusionModelType modelType,
                                      MNNForwardType backendType, int memoryMode);
    virtual ~Diffusion() = default;
    virtual bool run(const std::string prompt, const std::string imagePath, int iterNum,
                     int randomSeed, std::function<void(int)> progressCallback) = 0;
    virtual bool load() = 0;
};
}
}
#endif
