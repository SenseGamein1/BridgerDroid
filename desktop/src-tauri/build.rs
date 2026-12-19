fn main() -> Result<(), Box<dyn std::error::Error>> {
    let protoc = protoc_bin_vendored::protoc_bin_path()?;
    std::env::set_var("PROTOC", protoc);

    prost_build::Config::new()
        .compile_protos(
            &["../../shared-proto/schema/bridge.proto"],
            &["../../shared-proto/schema"],
        )?;

    println!("cargo:rerun-if-changed=../../shared-proto/schema/bridge.proto");
    tauri_build::build();
    Ok(())
}
