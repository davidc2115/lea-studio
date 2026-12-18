#include <jni.h>
#include <memory>
#include <string>
#include <exception>
#include "diffusion/diffusion.hpp"
#include <MNN/MNNForwardType.h>

using MNN::DIFFUSION::Diffusion;
using MNN::DIFFUSION::DiffusionModelType;
using MNN::DIFFUSION::STABLE_DIFFUSION_1_5;

extern "C" JNIEXPORT jlong JNICALL
Java_com_leastudio_app_LeaBridge_nativeMnnCreate(JNIEnv* env, jobject, jstring modelPath,
                                                  jint backendType, jint memoryMode) {
    if (!modelPath) return 0;
    const char* rawPath = env->GetStringUTFChars(modelPath, nullptr);
    if (!rawPath) return 0;
    std::string path(rawPath);
    env->ReleaseStringUTFChars(modelPath, rawPath);
    try {
        std::unique_ptr<Diffusion> engine(Diffusion::createDiffusion(
            path, STABLE_DIFFUSION_1_5, static_cast<MNNForwardType>(backendType), memoryMode));
        if (!engine || !engine->load()) return 0;
        return reinterpret_cast<jlong>(engine.release());
    } catch (...) {
        return 0;
    }
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_leastudio_app_LeaBridge_nativeMnnGenerate(JNIEnv* env, jobject owner, jlong handle,
                                                    jstring prompt, jstring outputPath,
                                                    jint steps, jint seed) {
    auto* engine = reinterpret_cast<Diffusion*>(handle);
    if (!engine || !prompt || !outputPath) return env->NewStringUTF("MNN engine or arguments unavailable");
    const char* rawPrompt = env->GetStringUTFChars(prompt, nullptr);
    const char* rawOutput = env->GetStringUTFChars(outputPath, nullptr);
    if (!rawPrompt || !rawOutput) {
        if (rawPrompt) env->ReleaseStringUTFChars(prompt, rawPrompt);
        if (rawOutput) env->ReleaseStringUTFChars(outputPath, rawOutput);
        return env->NewStringUTF("Unable to read generation arguments");
    }
    std::string promptText(rawPrompt);
    std::string outputFile(rawOutput);
    env->ReleaseStringUTFChars(prompt, rawPrompt);
    env->ReleaseStringUTFChars(outputPath, rawOutput);
    try {
        jclass cls = env->GetObjectClass(owner);
        jmethodID progressMethod = env->GetMethodID(cls, "onMnnProgress", "(I)V");
        bool ok = engine->run(promptText, outputFile, static_cast<int>(steps),
                              static_cast<int>(seed),
                              [env, owner, progressMethod](int progress) {
                                  if (progressMethod) env->CallVoidMethod(owner, progressMethod, progress);
                              });
        return env->NewStringUTF(ok ? "OK" : "MNN diffusion generation failed");
    } catch (const std::exception& e) {
        return env->NewStringUTF(e.what());
    } catch (...) {
        return env->NewStringUTF("Unknown MNN diffusion error");
    }
}

extern "C" JNIEXPORT void JNICALL
Java_com_leastudio_app_LeaBridge_nativeMnnRelease(JNIEnv*, jobject, jlong handle) {
    delete reinterpret_cast<Diffusion*>(handle);
}
