module Plot exposing (ResultData, Tool, choose, decoder, defaults, invocation, request, validate, view)

import Html exposing (Html, a, button, div, form, h2, input, label, nav, p, small, span, text)
import Html.Attributes as A
import Html.Events as On
import Job exposing (State(..))
import Json.Decode as D exposing (Decoder)
import Json.Encode as E
import VirtualDom as V


type Tool
    = Hypot
    | Direction
    | Power


type alias Spec =
    { name : String
    , title : String
    , first : String
    , second : String
    , formula : String
    , quantity : String
    , hint : String
    , args : ( String, String )
    }


spec : Tool -> Spec
spec tool =
    case tool of
        Hypot ->
            Spec "hypot" "Find the diagonal" "Width" "Height" "√(width² + height²)" "Diagonal" "Enter side lengths from 0.01 to 9999." ( "3", "4" )

        Direction ->
            Spec "atan2" "Find a direction" "Vertical y" "Horizontal x" "atan2(y, x)" "Radians" "Enter y first, then x, from −9999 to 9999. Positive angles turn counterclockwise from +x." ( "1", "-1" )

        Power ->
            Spec "pow" "Explore powers" "Base" "Exponent" "base ^ exponent" "Power" "Choose a base from 0.1 to 10 and an exponent from 0.1 to 12." ( "2", "5" )


choose : String -> Tool
choose hash =
    case hash of
        "#atan2" ->
            Direction

        "#pow" ->
            Power

        _ ->
            Hypot


defaults : Tool -> ( String, String )
defaults tool =
    (spec tool).args


validate : Tool -> String -> String -> Result String ( Float, Float )
validate tool first second =
    case ( String.toFloat first, String.toFloat second ) of
        ( Just x, Just y ) ->
            let
                valid : Bool
                valid =
                    case tool of
                        Hypot ->
                            min x y >= 0.01 && max x y <= 9999

                        Direction ->
                            max (abs x) (abs y) <= 9999 && (x /= 0 || y /= 0)

                        Power ->
                            x >= 0.1 && x <= 10 && y >= 0.1 && y <= 12
            in
            if valid && not (isNaN x || isNaN y || isInfinite x || isInfinite y) then
                Ok ( x, y )

            else if tool == Direction && x == 0 && y == 0 then
                Err "Use a nonzero vector."

            else
                Err (spec tool).hint

        _ ->
            Err "Enter two finite numbers."


request : Tool -> Float -> Float -> E.Value
request tool x y =
    E.object [ ( "name", E.string ("cr_" ++ (spec tool).name) ), ( "x", E.float x ), ( "y", E.float y ) ]


type alias ResultData =
    { x : Float, y : Float, value : Float, curve : List Float }


decoder : Tool -> Decoder ResultData
decoder tool =
    D.map4 ResultData (D.field "x" D.float) (D.field "y" D.float) (D.field "value" D.float) (D.field "curve" (D.list D.float))
        |> D.andThen
            (\data ->
                if
                    List.length data.curve
                        == (if tool == Power then
                                81

                            else
                                0
                           )
                        && not (isInfinite data.value || isNaN data.value)
                then
                    D.succeed data

                else
                    D.fail "Invalid plot result."
            )


view : Tool -> ( String, String ) -> State ResultData -> String -> (String -> msg) -> (String -> msg) -> msg -> msg -> Html msg
view tool ( first, second ) state terminal editA editB reset run =
    let
        info : Spec
        info =
            spec tool

        field : String -> String -> String -> String -> (String -> msg) -> Html msg
        field name id title value change =
            label [] [ span [ A.id name ] [ text title ], input [ A.id id, A.type_ "number", A.step "any", A.required True, A.value value, On.onInput change ] [] ]

        hint : String
        hint =
            case state of
                Failed reason ->
                    reason

                _ ->
                    info.hint
    in
    div [ A.id "demo" ]
        [ nav [ A.id "tools", A.attribute "aria-label" "Function" ]
            (List.map
                (\item ->
                    a
                        (A.href ("#" ++ (spec item).name)
                            :: (if item == tool then
                                    [ A.attribute "aria-current" "page" ]

                                else
                                    []
                               )
                        )
                        [ text ("cr_" ++ (spec item).name) ]
                )
                [ Hypot, Direction, Power ]
            )
        , div [ A.class "grid" ]
            [ div [ A.class "panel" ]
                [ div [ A.class "row" ] [ h2 [ A.id "task" ] [ text info.title ], button [ A.id "reset", On.onClick reset ] [ text "Reset" ] ]
                , p [ A.id "hint", A.class "fine", A.attribute "role" "status" ] [ text hint ]
                , form [ On.onSubmit run ]
                    [ field "first" "a" info.first first editA
                    , field "second" "b" info.second second editB
                    , button [ A.class "primary" ] [ text "Run ↵" ]
                    ]
                , div [ A.class "terminal" ]
                    [ div [ A.class "row" ] [ span [ A.class "eyebrow" ] [ text "Terminal" ], small [ A.id "state" ] [ text terminal ] ]
                    , p [ A.class "fine", A.id "prompt" ]
                        [ text
                            ("Enter two numbers separated by a space, e.g. "
                                ++ (if tool == Hypot then
                                        "8 15"

                                    else
                                        Tuple.first info.args ++ " " ++ Tuple.second info.args
                                   )
                                ++ ", then press Enter. Use ← and → to edit or ↑ and ↓ for history."
                            )
                        ]
                    , div [ A.id "tty" ] []
                    ]
                ]
            , div [ A.class "panel plot" ]
                [ div [ A.class "row eyebrow" ] [ span [ A.id "formula" ] [ text info.formula ], span [] [ text "f64" ] ]
                , case state of
                    Done data ->
                        plot tool data

                    _ ->
                        text ""
                , div [ A.class "row" ]
                    [ span [ A.id "quantity" ] [ text info.quantity ]
                    , Html.output [ A.attribute "aria-live" "polite" ]
                        [ case state of
                            Done data ->
                                text (String.fromFloat data.value)

                            _ ->
                                text "…"
                        ]
                    ]
                ]
            ]
        ]


svg : String -> List (Html.Attribute msg) -> List (Html msg) -> Html msg
svg =
    V.nodeNS "http://www.w3.org/2000/svg"


path : String -> String -> Html msg
path color d =
    svg "path" [ A.attribute "d" d, A.attribute "stroke" color, A.attribute "stroke-width" "3", A.attribute "fill" "none" ] []


pair : Float -> Float -> String
pair x y =
    String.fromFloat x ++ " " ++ String.fromFloat y


plot : Tool -> ResultData -> Html msg
plot tool data =
    let
        lime : String
        lime =
            "#d3fa83"

        pale : String
        pale =
            "#9edccc"
    in
    svg "svg"
        [ A.id "graph", A.attribute "viewBox" "0 0 400 260", A.attribute "role" "img", A.attribute "aria-label" ((spec tool).formula ++ " for " ++ pair data.x data.y ++ " gives " ++ String.fromFloat data.value) ]
        (case tool of
            Hypot ->
                let
                    scale : Float
                    scale =
                        min (250 / data.x) (185 / data.y)

                    x : Float
                    x =
                        200 + data.x * scale / 2

                    y : Float
                    y =
                        130 + data.y * scale / 2
                in
                [ path pale ("M" ++ pair (400 - x) y ++ "H" ++ String.fromFloat x ++ "V" ++ String.fromFloat (260 - y))
                , path lime ("M" ++ pair (400 - x) y ++ "L" ++ pair x (260 - y))
                , caption 190 (y + 24) data.x
                , caption (x + 9) 132 data.y
                , caption 125 111 data.value
                ]

            Direction ->
                let
                    tip : Float -> String
                    tip radius =
                        pair (200 + radius * cos data.value) (130 - radius * sin data.value)
                in
                [ path pale "M35 130H365 M200 14V246"
                , svg "circle" [ A.attribute "cx" "200", A.attribute "cy" "130", A.attribute "r" "101", A.attribute "stroke" pale, A.attribute "fill" "#a7eddf16" ] []
                , path lime ("M200 130L" ++ tip 101)
                , svg "text" [ A.attribute "x" "368", A.attribute "y" "150" ] [ text "x" ]
                , svg "text" [ A.attribute "x" "210", A.attribute "y" "20" ] [ text "y" ]
                , path lime
                    ("M253 130A53 53 0 0 "
                        ++ (if data.value < 0 then
                                "1 "

                            else
                                "0 "
                           )
                        ++ tip 53
                    )
                ]

            Power ->
                [ path pale "M52 18V220H352"
                , path lime ("M" ++ String.join "L" (List.indexedMap (\i n -> pair (52 + toFloat i * 3.5) (220 - 176 * n / max 1 data.value)) data.curve))
                , caption 52 244 0
                , caption 330 244 data.y
                , caption 291 (206 - 176 * data.value / max 1 data.value) data.value
                ]
        )


caption : Float -> Float -> Float -> Html msg
caption x y value =
    let
        raw : String
        raw =
            String.fromFloat value

        width : List (Html.Attribute msg)
        width =
            if String.length raw > 7 then
                [ A.attribute "textLength" "78", A.attribute "lengthAdjust" "spacingAndGlyphs" ]

            else
                []
    in
    svg "text" ([ A.attribute "x" (String.fromFloat (min 318 x)), A.attribute "y" (String.fromFloat y) ] ++ width) [ text raw ]


invocation : Tool -> ResultData -> String
invocation tool result =
    "core-math-wasm --scalar cr_" ++ (spec tool).name ++ " " ++ pair result.x result.y
