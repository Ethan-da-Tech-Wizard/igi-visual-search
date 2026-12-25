find_package(GTest REQUIRED)

add_executable(igi_smoke_test
    main.cpp
    smoke_test.cpp
    daemon_test.cpp
    hotkey_listener_test.cpp
    image_converter_test.cpp
    screen_geometry_test.cpp
    ocr_engine_test.cpp
    fuzzy_search_test.cpp
    pdf_ingestor_test.cpp
    screen_capture_test.cpp
    search_session_test.cpp
)

find_package(Qt6 REQUIRED COMPONENTS Test)

# Use GTest::gtest (not gtest_main) because we supply our own main()
# that initialises QCoreApplication before running tests, which is
# required for QSignalSpy and any other Qt primitives used in tests.
target_link_libraries(igi_smoke_test PRIVATE
    igi_core
    Qt6::Test
    GTest::gtest
    GTest::gmock
)

include(GoogleTest)
# Unit tests exercise capture fallbacks; they must not attempt to grab a live
# compositor window (which is inherently racy on Xwayland/Wayland).  The
# production service continues to use the configured Wayland platform.
gtest_discover_tests(igi_smoke_test
    PROPERTIES ENVIRONMENT "QT_QPA_PLATFORM=offscreen"
)
