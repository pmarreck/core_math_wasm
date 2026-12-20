port module Main exposing (Model, Msg, main)

import Browser
import Console
import Html exposing (Html, div, text)
import Html.Attributes as A
import Job exposing (State(..))
import Json.Decode as D exposing (Decoder)
import Json.Encode as E
import LineEditor
import Measure
import Plot


port request : E.Value -> Cmd msg


port reply : (D.Value -> msg) -> Sub msg


type Model
    = Invalid String
    | Diagram Chart
    | Terminal Int (List Console.Group) Console.Model
    | Benchmark Int (List Int) Int (State Measure.Stats)


type alias Chart =
    { tool : Plot.Tool
    , first : String
    , second : String
    , terminal : String
    , serial : Int
    , state : State Plot.ResultData
    , editor : LineEditor.Editor
    }


type Msg
    = Received D.Value
    | First String
    | Second String
    | Reset
    | Compute
    | Command Console.Msg
    | Points String
    | Run
    | Cancel


main : Program D.Value Model Msg
main =
    Browser.element
        { init = init
        , update = update
        , view = view
        , subscriptions = \_ -> reply Received
        }


init : D.Value -> ( Model, Cmd Msg )
init flags =
    case D.decodeValue Job.envelope flags of
        Ok ( "plot", _, data ) ->
            case D.decodeValue D.string data of
                Ok fragment ->
                    chart 1 "Loading local Wasm…" (Plot.choose fragment)

                Err problem ->
                    invalid problem

        Ok ( "cli", _, data ) ->
            case D.decodeValue (D.list group) data of
                Ok groups ->
                    ( Terminal 0 groups Console.initial, Cmd.none )

                Err problem ->
                    invalid problem

        Ok ( "measure", _, data ) ->
            case D.decodeValue (D.list D.int) data of
                Ok sizes ->
                    if List.member 512 sizes && List.all (\size -> size >= 1 && size <= 16384) sizes then
                        ( Benchmark 0 sizes 512 Ready, Cmd.none )

                    else
                        ( Invalid "Invalid cloud sizes.", Cmd.none )

                Err problem ->
                    invalid problem

        Ok _ ->
            ( Invalid "Unknown lab section.", Cmd.none )

        Err problem ->
            invalid problem


group : Decoder Console.Group
group =
    D.map2 Console.Group
        (D.field "title" D.string)
        (D.field "choices" (D.list (D.map2 Tuple.pair (D.index 0 D.string) (D.index 1 D.string))))


invalid : D.Error -> ( Model, Cmd Msg )
invalid problem =
    ( Invalid ("Could not initialize the lab. " ++ D.errorToString problem), Cmd.none )


chart : Int -> String -> Plot.Tool -> ( Model, Cmd Msg )
chart serial terminal tool =
    let
        ( first, second ) =
            Plot.defaults tool
    in
    compute { tool = tool, first = first, second = second, serial = serial, terminal = terminal, state = Ready, editor = LineEditor.init { limit = 64, historyLimit = 32 } }


compute : Chart -> ( Model, Cmd Msg )
compute model =
    case Plot.validate model.tool model.first model.second of
        Err message ->
            plotError model message

        Ok ( x, y ) ->
            let
                id : Int
                id =
                    model.serial + 1
            in
            ( Diagram { model | state = Running id, serial = id }, request (Job.send "plot" id (Plot.request model.tool x y)) )


plotError : Chart -> String -> ( Model, Cmd Msg )
plotError model message =
    redraw { model | state = Failed message }


update : Msg -> Model -> ( Model, Cmd Msg )
update msg model =
    case ( msg, model ) of
        ( Received value, _ ) ->
            case D.decodeValue Job.envelope value of
                Err problem ->
                    invalid problem

                Ok response ->
                    receive response model

        ( First value, Diagram m ) ->
            ( Diagram { m | first = value }, Cmd.none )

        ( Second value, Diagram m ) ->
            ( Diagram { m | second = value }, Cmd.none )

        ( Reset, Diagram m ) ->
            chart m.serial m.terminal m.tool

        ( Compute, Diagram m ) ->
            compute m

        ( Command action, Terminal count groups cli ) ->
            let
                ( next, effect ) =
                    Console.update (count + 1) action cli
            in
            ( Terminal (count + 1) groups next, Maybe.map request effect |> Maybe.withDefault Cmd.none )

        ( Points value, Benchmark count sizes _ state ) ->
            case String.toInt value of
                Just n ->
                    if List.member n sizes && not (Job.busy state) then
                        ( Benchmark count sizes n Ready, Cmd.none )

                    else
                        ( model, Cmd.none )

                Nothing ->
                    ( model, Cmd.none )

        ( Run, Benchmark count sizes n state ) ->
            if Job.busy state then
                ( model, Cmd.none )

            else
                ( Benchmark (count + 1) sizes n (Running (count + 1)), request (Job.send "measure" (count + 1) (E.int n)) )

        ( Cancel, Benchmark count sizes n _ ) ->
            ( Benchmark count sizes n Canceled, request (Job.send "cancel-measure" count E.null) )

        _ ->
            ( model, Cmd.none )


receive : ( String, Int, D.Value ) -> Model -> ( Model, Cmd Msg )
receive ( tag, id, data ) model =
    case ( tag, model ) of
        ( "cli", Terminal count groups cli ) ->
            ( Terminal count groups { cli | execution = Job.finish id (Job.result Console.decoder data) cli.execution }, Cmd.none )

        ( "measure", Benchmark count sizes n state ) ->
            ( Benchmark count sizes n (Job.finish id (Job.result (Measure.decoder n) data) state), Cmd.none )

        ( "plot", Diagram m ) ->
            if id /= m.serial || not (Job.busy m.state) then
                ( model, Cmd.none )

            else
                case Job.result (Plot.decoder m.tool) data of
                    Ok result ->
                        redraw { m | state = Done result }

                    Err problem ->
                        plotError m problem

        ( "terminal", Diagram m ) ->
            case D.decodeValue D.bool data of
                Ok connected ->
                    ( Diagram
                        { m
                            | terminal =
                                if connected then
                                    "Ghostty · Local Wasm"

                                else
                                    "Terminal unavailable · Use the form"
                        }
                    , Cmd.none
                    )

                Err problem ->
                    invalid problem

        ( "fragment", Diagram m ) ->
            case D.decodeValue D.string data of
                Ok fragment ->
                    if List.member fragment [ "", "#hypot", "#atan2", "#pow" ] then
                        chart m.serial m.terminal (Plot.choose fragment)

                    else
                        ( model, Cmd.none )

                Err problem ->
                    invalid problem

        ( "keys", Diagram m ) ->
            case D.decodeValue D.string data of
                Ok chunk ->
                    let
                        ( editor, submissions ) =
                            LineEditor.feed chunk m.editor

                        changed : Chart
                        changed =
                            { m | editor = editor }
                    in
                    case submissions of
                        [] ->
                            redraw changed

                        _ ->
                            List.foldl submit ( Diagram changed, Cmd.none ) submissions

                Err problem ->
                    invalid problem

        ( "paste", Diagram m ) ->
            case D.decodeValue D.string data of
                Ok chunk ->
                    redraw { m | editor = LineEditor.paste chunk m.editor }

                Err problem ->
                    invalid problem

        _ ->
            ( Invalid "Unexpected lab message.", Cmd.none )


view : Model -> Html Msg
view model =
    case model of
        Invalid problem ->
            div [ A.attribute "role" "alert" ] [ text problem ]

        Diagram m ->
            Plot.view m.tool ( m.first, m.second ) m.state m.terminal First Second Reset Compute

        Terminal _ groups cli ->
            Html.map Command (Console.view groups cli)

        Benchmark _ sizes n state ->
            Measure.view sizes n state Points Run Cancel


submit : String -> ( Model, Cmd Msg ) -> ( Model, Cmd Msg )
submit line ( model, previous ) =
    case model of
        Diagram m ->
            let
                ( next, effect ) =
                    case String.words line of
                        [ first, second ] ->
                            compute { m | first = first, second = second }

                        _ ->
                            plotError m "Enter two numbers."
            in
            ( next, Cmd.batch [ previous, effect ] )

        _ ->
            ( model, previous )


redraw : Chart -> ( Model, Cmd Msg )
redraw m =
    let
        line : { text : String, cursor : Int }
        line =
            LineEditor.snapshot m.editor

        ( command, output ) =
            case m.state of
                Done data ->
                    ( Plot.invocation m.tool data, String.fromFloat data.value )

                Failed reason ->
                    ( "core-math-wasm", reason )

                _ ->
                    ( "core-math-wasm", "…" )

        payload : E.Value
        payload =
            E.object
                [ ( "output", E.list E.string [ "$ " ++ command, output ] )
                , ( "prefix", E.string "> " )
                , ( "text", E.string line.text )
                , ( "cursor", E.int line.cursor )
                ]
    in
    ( Diagram m, request (Job.send "paint" m.serial payload) )
