#include "common.hpp"
#include "interchange.hpp"
#include "body/giysi.hpp"
#include "body/kalip.hpp"
#include "body/yuzey.hpp"
#include <filesystem>
#include <iostream>
#include <stdexcept>

namespace nobody::body {
void completeShirt(Mesh& shirt, const BodyFrame& frame);
}

int main(int argc, char** argv) try {
    if (argc != 2) throw std::invalid_argument("usage: cincon_native_viewmodel_export OUTPUT.nobody");
    const std::filesystem::path output = argv[1];
    if (output.extension() != ".nobody") throw std::invalid_argument("output must end in .nobody");

    // Use the upstream project's own measured adult body, tailored shirt and
    // continuous arm/hand cages. No generated or third-party mesh is involved.
    constexpr double age = 58.0;
    const auto head = nobody::kafaKur(age);
    auto fabric = nobody::body::TISORT;
    fabric.burus = 0;
    fabric.esne = {0, 0, 0};

    const auto pattern = nobody::body::dik(fabric, head);
    const auto frame = nobody::body::bodyFrame(age);

    nobody::Scene viewmodel;
    nobody::body::shirtSurface(viewmodel, pattern, age, false);
    if (viewmodel.size() != 1 || viewmodel.front().material != nobody::Cloth)
        throw std::runtime_error("Upstream shirt generator did not produce the expected first cloth mesh");

    nobody::body::completeShirt(viewmodel.front(), frame);
    nobody::body::addArms(viewmodel);

    if (viewmodel.size() != 3 || viewmodel[1].material != nobody::Skin || viewmodel[2].material != nobody::Skin)
        throw std::runtime_error("Expected exactly one tailored shirt and two anatomical arm/hand meshes");

    uint64_t vertices = 0, triangles = 0;
    for (const auto& mesh : viewmodel) {
        vertices += mesh.vertices.size();
        triangles += mesh.indices.size() / 3;
    }
    nobody::saveScene(output, viewmodel, {});
    std::cout << "NATIVE_VIEWMODEL=PASS\n"
              << "SOURCE=SamG-Coder/nobody-native:native/body/arms.cpp+shirt.cpp\n"
              << "MESHES=" << viewmodel.size() << "\n"
              << "VERTICES=" << vertices << "\n"
              << "TRIANGLES=" << triangles << "\n"
              << "OUTPUT=" << std::filesystem::absolute(output).string() << "\n";
    return 0;
} catch (const std::exception& error) {
    std::cerr << "NATIVE_VIEWMODEL=FAILED\n" << error.what() << '\n';
    return 1;
}
