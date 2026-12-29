//! `<webview>` — an operating-system web view embedded in the GPUIX window.
//!
//! The view is a native child of the window, not GPU-rendered content. GPUI
//! supplies the layout box and input chrome around it; WebKit/WebView2 owns the
//! pixels inside the box.

use std::cell::RefCell;
use std::rc::Rc;

use gpui::SharedString;

use super::{CustomElement, CustomElementFactory, CustomRenderContext};
#[cfg(any(target_os = "macos", target_os = "windows"))]
use crate::renderer::emit_event_full;

pub struct WebViewFactory;

impl CustomElementFactory for WebViewFactory {
    fn element_type(&self) -> &str {
        "webview"
    }

    fn create(&self, _id: u64) -> Box<dyn CustomElement> {
        Box::new(WebViewElement::default())
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
struct NativeWebView {
    inner: wry::WebView,
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
struct NativeWebView;

impl NativeWebView {
    fn set_bounds(&self, x: f64, y: f64, width: f64, height: f64) -> Result<(), String> {
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        {
            self.inner
                .set_bounds(wry::Rect {
                    position: wry::dpi::LogicalPosition::new(x, y).into(),
                    size: wry::dpi::LogicalSize::new(width, height).into(),
                })
                .map_err(|error| error.to_string())
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            let _ = (x, y, width, height);
            Err("webview is not supported on this platform".to_string())
        }
    }

    fn set_visible(&self, visible: bool) -> Result<(), String> {
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        {
            self.inner
                .set_visible(visible)
                .map_err(|error| error.to_string())
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            let _ = visible;
            Err("webview is not supported on this platform".to_string())
        }
    }

    fn load_url(&self, url: &str) -> Result<(), String> {
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        {
            self.inner.load_url(url).map_err(|error| error.to_string())
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            let _ = url;
            Err("webview is not supported on this platform".to_string())
        }
    }

    fn load_html(&self, html: &str) -> Result<(), String> {
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        {
            self.inner
                .load_html(html)
                .map_err(|error| error.to_string())
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            let _ = html;
            Err("webview is not supported on this platform".to_string())
        }
    }

    fn run_command(&self, command: &serde_json::Value) -> Result<(), String> {
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        {
            let command_type = command.get("type").and_then(|value| value.as_str());
            let result =
                match command_type {
                    Some("reload") => self.inner.reload(),
                    Some("goBack") => self.inner.go_back(),
                    Some("goForward") => self.inner.go_forward(),
                    Some("evaluateScript") => self.inner.evaluate_script(
                        command
                            .get("script")
                            .and_then(|value| value.as_str())
                            .unwrap_or(""),
                    ),
                    _ => return Err(
                        "webview command type must be reload, goBack, goForward, or evaluateScript"
                            .to_string(),
                    ),
                };
            result.map_err(|error| error.to_string())
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            let _ = command;
            Err("webview is not supported on this platform".to_string())
        }
    }
}

#[derive(Default)]
struct WebViewState {
    native: Option<Rc<NativeWebView>>,
    error: Option<String>,
    bounds: Option<(f64, f64, f64, f64)>,
    visible: Option<bool>,
}

pub struct WebViewElement {
    state: Rc<RefCell<WebViewState>>,
    src: Option<String>,
    html: Option<String>,
    user_agent: Option<String>,
    initialization_script: Option<String>,
    transparent: bool,
    incognito: bool,
    command: Option<serde_json::Value>,
}

impl Default for WebViewElement {
    fn default() -> Self {
        Self {
            state: Rc::new(RefCell::new(WebViewState::default())),
            src: None,
            html: None,
            user_agent: None,
            initialization_script: None,
            transparent: false,
            incognito: false,
            command: None,
        }
    }
}

impl WebViewElement {
    fn create_native(
        &self,
        window: &gpui::Window,
        ctx: &CustomRenderContext,
    ) -> Result<NativeWebView, String> {
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        {
            let mut builder = wry::WebViewBuilder::new()
                .with_bounds(wry::Rect {
                    position: wry::dpi::LogicalPosition::new(0.0, 0.0).into(),
                    size: wry::dpi::LogicalSize::new(0.0, 0.0).into(),
                })
                .with_visible(false)
                .with_transparent(self.transparent)
                .with_incognito(self.incognito)
                .with_focused(false)
                .with_accept_first_mouse(true);

            if let Some(user_agent) = &self.user_agent {
                builder = builder.with_user_agent(user_agent.clone());
            }
            if let Some(script) = &self.initialization_script {
                builder = builder.with_initialization_script(script.clone());
            }
            if let Some(src) = &self.src {
                builder = builder.with_url(src.clone());
            } else if let Some(html) = &self.html {
                builder = builder.with_html(html.clone());
            }

            {
                let callback = ctx.event_callback.clone();
                let element_id = ctx.id;
                builder = builder.with_on_page_load_handler(move |event, url| {
                    let event_type = match event {
                        wry::PageLoadEvent::Started => "loadStart",
                        wry::PageLoadEvent::Finished => "loadFinish",
                    };
                    emit_event_full(&callback, element_id, event_type, |payload| {
                        payload.value = Some(url.clone());
                    });
                });
            }
            {
                let callback = ctx.event_callback.clone();
                let element_id = ctx.id;
                builder = builder.with_document_title_changed_handler(move |title| {
                    emit_event_full(&callback, element_id, "titleChange", |payload| {
                        payload.value = Some(title.clone());
                    });
                });
            }
            {
                let callback = ctx.event_callback.clone();
                let element_id = ctx.id;
                builder = builder.with_navigation_handler(move |url| {
                    emit_event_full(&callback, element_id, "navigation", |payload| {
                        payload.value = Some(url.clone());
                    });
                    true
                });
            }
            {
                let callback = ctx.event_callback.clone();
                let element_id = ctx.id;
                builder = builder.with_ipc_handler(move |request| {
                    emit_event_full(&callback, element_id, "ipc", |payload| {
                        payload.value = Some(request.body().clone());
                    });
                });
            }

            return builder
                .build_as_child(&*window)
                .map(|inner| NativeWebView { inner })
                .map_err(|error| error.to_string());
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            let _ = (window, ctx);
            Err("webview is currently supported on macOS and Windows only".to_string())
        }
    }

    fn sync_content(&mut self) {
        let (src, html) = (self.src.clone(), self.html.clone());
        let mut state = self.state.borrow_mut();
        let Some(native) = state.native.clone() else {
            return;
        };
        let result = if let Some(src) = src {
            native.load_url(&src)
        } else if let Some(html) = html {
            native.load_html(&html)
        } else {
            return;
        };
        if let Err(error) = result {
            state.error = Some(error);
        }
    }

    fn sync_command(&mut self) {
        let Some(command) = self.command.clone() else {
            return;
        };
        let mut state = self.state.borrow_mut();
        let Some(native) = state.native.clone() else {
            return;
        };
        if let Err(error) = native.run_command(&command) {
            state.error = Some(error);
        }
    }
}

impl CustomElement for WebViewElement {
    fn render(
        &mut self,
        ctx: CustomRenderContext,
        window: &mut gpui::Window,
        _cx: &mut gpui::Context<crate::renderer::GpuixView>,
    ) -> gpui::AnyElement {
        use gpui::prelude::*;

        {
            let mut state = self.state.borrow_mut();
            let mut created = false;
            if state.native.is_none() && state.error.is_none() {
                match self.create_native(window, &ctx) {
                    Ok(native) => {
                        state.native = Some(Rc::new(native));
                        created = true;
                    }
                    Err(error) => {
                        log::error!("webview creation failed: {error}");
                        state.error = Some(error);
                    }
                }
            }
            if created {
                if let (Some(native), Some(command)) = (state.native.clone(), self.command.clone())
                {
                    if let Err(error) = native.run_command(&command) {
                        state.error = Some(error);
                    }
                }
            }
        }

        let hidden = ctx.style.is_some_and(|style| {
            style.display.as_deref() == Some("none")
                || style.visibility.as_deref() == Some("hidden")
        });
        if hidden {
            let state = self.state.borrow();
            if let Some(native) = &state.native {
                if let Err(error) = native.set_visible(false) {
                    log::error!("webview hide failed: {error}");
                }
            }
        }
        let state = self.state.clone();
        let reporter: crate::automation::PaintReporter = Rc::new(move |bounds, _cx| {
            let mut state = state.borrow_mut();
            let Some(native) = state.native.clone() else {
                return;
            };
            let x = f64::from(f32::from(bounds.origin.x));
            let y = f64::from(f32::from(bounds.origin.y));
            let width = f64::from(f32::from(bounds.size.width));
            let height = f64::from(f32::from(bounds.size.height));
            let next = (x, y, width, height);
            if state.bounds != Some(next) {
                if let Err(error) = native.set_bounds(x, y, width, height) {
                    log::error!("webview bounds update failed: {error}");
                } else {
                    state.bounds = Some(next);
                }
            }
            let visible = !hidden && width > 0.0 && height > 0.0;
            if state.visible != Some(visible) {
                if let Err(error) = native.set_visible(visible) {
                    log::error!("webview visibility update failed: {error}");
                } else {
                    state.visible = Some(visible);
                }
            }
        });

        let container = gpui::div()
            .id(SharedString::from(format!("__gpuix_webview_{}", ctx.id)))
            .w_full()
            .h_full();
        let surface = super::custom_surface_with_reporter(container, &ctx, Some(reporter));

        let error = self.state.borrow().error.clone();
        if let Some(error) = error {
            surface
                .child(ctx.text(0, format!("WebView unavailable: {error}"), None))
                .into_any_element()
        } else {
            surface.into_any_element()
        }
    }

    fn set_prop(&mut self, key: &str, value: serde_json::Value) {
        match key {
            "src" => {
                self.src = value.as_str().map(str::to_string);
                self.sync_content();
            }
            "html" => {
                self.html = value.as_str().map(str::to_string);
                self.sync_content();
            }
            "userAgent" => self.user_agent = value.as_str().map(str::to_string),
            "initializationScript" => {
                self.initialization_script = value.as_str().map(str::to_string)
            }
            "transparent" => self.transparent = value.as_bool().unwrap_or(false),
            "incognito" => self.incognito = value.as_bool().unwrap_or(false),
            "command" => {
                self.command = if value.is_null() { None } else { Some(value) };
                self.sync_command();
            }
            _ => {}
        }
    }

    fn supported_props(&self) -> &'static [&'static str] {
        &[
            "src",
            "html",
            "userAgent",
            "initializationScript",
            "transparent",
            "incognito",
            "command",
        ]
    }

    fn supported_events(&self) -> &'static [&'static str] {
        &[
            "loadStart",
            "loadFinish",
            "titleChange",
            "navigation",
            "ipc",
        ]
    }

    fn destroy(&mut self) {
        self.state.borrow_mut().native = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn webview_props_are_declared() {
        let element = WebViewElement::default();
        assert!(element.supported_props().contains(&"src"));
        assert!(element.supported_props().contains(&"html"));
        assert!(element.supported_events().contains(&"loadFinish"));
        assert!(element.supported_events().contains(&"ipc"));
    }
}
