// SynkraOS para Windows.
//
// El programa es el mismo que corre en las tablets: esto solo lo envuelve en
// una ventana de escritorio para que se instale y se abra como cualquier otra
// aplicación, con su icono y sin barra de navegador.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("SynkraOS no pudo arrancar");
}
