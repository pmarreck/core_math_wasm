module Measure exposing (Pair, Stats, decoder, view)

import Html exposing (Html, a, button, div, label, option, p, select, table, tbody, td, text, th, thead, tr)
import Html.Attributes as A
import Html.Events as On
import Job exposing (State(..))
import Json.Decode as D exposing (Decoder)


type alias Pair a =
    { scalar : a, worth : a }


pair : Decoder a -> Decoder (Pair a)
pair decode =
    D.map2 Pair (D.field "scalar" decode) (D.field "worth" decode)


type alias Stats =
    { points : Int
    , calls : Int
    , median : Pair Float
    , passes : Pair Int
    , setup : Float
    , compile : Float
    , left : Float
    , right : Float
    }


decoder : Int -> Decoder Stats
decoder expected =
    D.field "mismatch" (D.nullable D.int)
        |> D.andThen
            (\mismatch ->
                case mismatch of
                    Just point ->
                        D.fail ("Coordinate mismatch at point " ++ String.fromInt (point + 1))

                    Nothing ->
                        D.map8 Stats
                            (D.field "points" D.int)
                            (D.field "batchCalls" D.int)
                            (D.field "median" (pair D.float))
                            (D.field "passes" (pair D.int))
                            (D.field "setupMs" D.float)
                            (D.field "compileMs" D.float)
                            (D.field "left" D.float)
                            (D.field "right" D.float)
                            |> D.andThen (verify expected)
            )


verify : Int -> Stats -> Decoder Stats
verify expected stats =
    if stats.left /= stats.right then
        D.fail ("Checksums differ. Individual " ++ String.fromFloat stats.left ++ ", batched " ++ String.fromFloat stats.right)

    else if stats.points /= expected || stats.calls /= (expected + 4095) // 4096 || stats.passes.scalar <= 0 || stats.passes.worth <= 0 || stats.median.scalar < 0 || stats.median.worth < 0 then
        D.fail "Unexpected workload or measurement."

    else
        D.succeed stats


view : List Int -> Int -> State Stats -> (String -> msg) -> msg -> msg -> Html msg
view sizes points state choose run cancel =
    let
        busy : Bool
        busy =
            Job.busy state
    in
    div []
        [ div [ A.class "row" ]
            [ label []
                [ text "Points per cloud "
                , select [ A.id "points", On.onInput choose, A.disabled busy ]
                    (List.map (\n -> option [ A.selected (n == points), A.value (String.fromInt n) ] [ text (String.fromInt n) ]) sizes)
                ]
            , button [ A.id "start", On.onClick run, A.disabled busy ] [ text "Run benchmark" ]
            , button [ A.id "stop", On.onClick cancel, A.hidden (not busy) ] [ text "Cancel" ]
            ]
        , p [ A.id "status", A.attribute "role" "status" ] [ text (status state) ]
        , case state of
            Done stats ->
                results stats

            _ ->
                div [ A.id "results", A.hidden True ] []
        ]


status : State Stats -> String
status state =
    case state of
        Ready ->
            "Ready to measure on this device."

        Canceled ->
            "Canceled."

        Failed reason ->
            reason

        Running _ ->
            "Warming up and measuring…"

        Done data ->
            "Both coordinates matched for all " ++ String.fromInt data.points ++ " points in all 12 rounds."


grouped : Int -> String
grouped n =
    if n < 1000 then
        String.fromInt n

    else
        grouped (n // 1000) ++ "," ++ String.padLeft 3 '0' (String.fromInt (modBy 1000 n))


format : Float -> String
format n =
    if n == 0 then
        "Below timer resolution"

    else if n < 0.0001 then
        String.fromFloat n

    else
        String.fromFloat (toFloat (round (n * 10000)) / 10000)


results : Stats -> Html msg
results stats =
    div [ A.id "results" ]
        [ table []
            [ thead [] [ tr [] (List.map (\name -> th [] [ text name ]) [ "Path", "Calls per cloud", "Median µs per cloud" ]) ]
            , tbody []
                [ tr []
                    [ td [] [ text "Individual Wasm" ]
                    , td [ A.id "calls" ] [ text (grouped (8 * stats.points)) ]
                    , td [ A.id "individual" ] [ text (format stats.median.scalar) ]
                    ]
                , tr []
                    [ td [] [ a [ A.href "#worth" ] [ text "Worth" ], text " batch" ]
                    , td [ A.id "batchCalls" ] [ text (grouped stats.calls) ]
                    , td [ A.id "batched" ] [ text (format stats.median.worth) ]
                    ]
                ]
            ]
        , p [ A.id "checks" ] [ text ("Scalar checksum " ++ String.fromFloat stats.left ++ " · Batch checksum " ++ String.fromFloat stats.right) ]
        , p [ A.id "setup" ] [ text ("Setup " ++ String.fromFloat stats.setup ++ " ms · Compilation " ++ String.fromFloat stats.compile ++ " ms · Clouds per trial " ++ grouped stats.passes.scalar ++ " individual, " ++ grouped stats.passes.worth ++ " batched") ]
        ]
